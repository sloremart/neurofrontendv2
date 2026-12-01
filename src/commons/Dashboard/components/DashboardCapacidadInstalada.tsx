import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  Box, Typography, Paper, Grid, CircularProgress, Alert, AlertTitle,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Chip, LinearProgress, Tooltip, IconButton, MenuItem, Select,
  FormControl, InputLabel, SelectChangeEvent, Tabs, Tab, TextField,
} from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import EventIcon from "@mui/icons-material/Event";
import CONFIG from "../../../config/api.js";

const sedeLabel = (id_sede: number) => `S0${id_sede - 1}`;
const sedeColor = (id_sede: number) =>
  id_sede === 2
    ? { bgcolor: "#EDE9FB", color: "#6D28D9" }
    : { bgcolor: "#F3E8FF", color: "#7C3AED" };

// ── Tipos ──────────────────────────────────────────────────────────────────
interface Consultorio {
  con_id: number;
  consultorio: string;
  id_sede: number;
  total_programado: number;
  disponibles: number;
  agendados: number;
  bloqueados: number;
}
interface Servicio {
  asunto_id: number;
  servicio: string;
  cod_medi: string;
  medico: string;
  id_sede: number;
  agendados: number;
}
interface Medico {
  medico: string;
  cod_medi: string;
  id_sede: number;
  consultorio: string;
  slots_totales: number;
  citas_agendadas: number;
  slots_disponibles: number;
  slots_bloqueados: number;
}
interface Resumen {
  total_programado: number;
  agendados: number;
  disponibles: number;
  bloqueados: number;
  pct_ocupacion: number;
}
interface BloqueadoDetalle {
  fecha: string;
  consultorio: string;
  medico: string;
  bloqueados: number;
}
interface DisponibleDetalle {
  fecha: string;
  consultorio: string;
  id_sede: number;
  disponibles: number;
}
interface ComponentePool {
  servicio: string;
  agendados: number;
  confirmadas: number;
  canceladas: number;
}
interface Comparativo {
  servicio: string;
  sede: string;
  diario: number;
  mensual: number;
  capacidad_excel: number;   // denominador del periodo (mensual proporcional a los días)
  componentes: ComponentePool[];
  unidad: string;
  agendados: number;
  confirmadas: number;
  canceladas: number;
  disponibles: number | null;
  pct_ocupacion: number | null;
}
interface DatosCap {
  ok: boolean;
  mes: string;
  fecha_ini: string;
  fecha_fin: string;
  resumen: Resumen;
  consultorios: Consultorio[];
  servicios: Servicio[];
  comparativo: Comparativo[];
  medicos: Medico[];
  bloqueados_detalle: BloqueadoDetalle[];
  disponibles_detalle: DisponibleDetalle[];
}

// ── Helpers ────────────────────────────────────────────────────────────────
const pct = (num: number, den: number) =>
  den > 0 ? Math.round((num / den) * 100) : 0;

const colorOcupacion = (p: number): "success" | "warning" | "error" | "info" => {
  if (p >= 85) return "success";
  if (p >= 60) return "info";
  if (p >= 35) return "warning";
  return "error";
};

const fmtFecha = (iso: string) => {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.split("-");
  const meses = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];
  return `${d} ${meses[parseInt(m) - 1]} ${y}`;
};

const hoy = () => new Date().toISOString().slice(0, 10);
const primerDiaMes = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};

// ── Alertas ────────────────────────────────────────────────────────────────
interface Alerta { tipo: "error" | "warning" | "success" | "info"; titulo: string; detalle: string; }

const generarAlertas = (datos: DatosCap): Alerta[] => {
  const alertas: Alerta[] = [];
  if (datos.resumen.pct_ocupacion < 35) {
    alertas.push({ tipo: "error", titulo: `Ocupación global crítica: ${datos.resumen.pct_ocupacion}%`, detalle: `Solo ${datos.resumen.agendados.toLocaleString("es-CO")} de ${datos.resumen.total_programado.toLocaleString("es-CO")} slots tienen cita. Quedan ${datos.resumen.disponibles.toLocaleString("es-CO")} cupos sin usar.` });
  } else if (datos.resumen.pct_ocupacion < 60) {
    alertas.push({ tipo: "warning", titulo: `Ocupación global baja: ${datos.resumen.pct_ocupacion}%`, detalle: `${datos.resumen.disponibles.toLocaleString("es-CO")} cupos disponibles sin agendar.` });
  }
  datos.consultorios.filter((c) => c.agendados === 0 && c.total_programado > 10).forEach((c) => {
    alertas.push({ tipo: "error", titulo: `Sin citas: ${c.consultorio}`, detalle: `${c.total_programado} slots programados y ninguna cita agendada.` });
  });
  datos.consultorios.filter((c) => c.total_programado > 0 && c.bloqueados / c.total_programado > 0.25 && c.bloqueados > 20).forEach((c) => {
    const p = Math.round((c.bloqueados / c.total_programado) * 100);
    alertas.push({ tipo: "warning", titulo: `Bloqueos elevados: ${c.consultorio}`, detalle: `${c.bloqueados} slots bloqueados (${p}% de su agenda).` });
  });
  const llenos = datos.consultorios.filter((c) => c.total_programado > 10 && c.agendados / c.total_programado >= 0.95);
  if (llenos.length > 0) {
    alertas.push({ tipo: "success", titulo: `${llenos.length} consultorio(s) con ocupación ≥ 95%`, detalle: llenos.map((c) => c.consultorio).join(" · ") });
  }
  if (datos.servicios.length > 0) {
    const agg: Record<string, number> = {};
    datos.servicios.forEach((s) => { agg[s.servicio] = (agg[s.servicio] || 0) + s.agendados; });
    const topSvc = Object.entries(agg).sort((a, b) => b[1] - a[1])[0];
    const totalSvc = datos.servicios.reduce((a, s) => a + s.agendados, 0);
    const p = totalSvc > 0 ? Math.round((topSvc[1] / totalSvc) * 100) : 0;
    alertas.push({ tipo: "info", titulo: `Servicio más demandado: ${topSvc[0]}`, detalle: `Concentra el ${p}% de las citas agendadas (${topSvc[1].toLocaleString("es-CO")} citas).` });
  }
  return alertas;
};

// ── KPI Card ───────────────────────────────────────────────────────────────
const KpiCard: React.FC<{ label: string; value: string | number; sub?: string; color?: string }> = ({ label, value, sub, color = "#6D28D9" }) => (
  <Paper elevation={0} sx={{ p: 2.5, border: "1px solid", borderColor: "divider", borderTop: `3px solid ${color}`, borderRadius: 2, height: "100%" }}>
    <Typography sx={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.2, textTransform: "uppercase", color: "text.secondary", mb: 0.5 }}>{label}</Typography>
    <Typography sx={{ fontSize: 28, fontWeight: 800, color: "text.primary", lineHeight: 1 }}>
      {typeof value === "number" ? value.toLocaleString("es-CO") : value}
    </Typography>
    {sub && <Typography sx={{ fontSize: 11, color: "text.secondary", mt: 0.5 }}>{sub}</Typography>}
  </Paper>
);

// ── Tab Panel ──────────────────────────────────────────────────────────────
const TabPanel: React.FC<{ children: React.ReactNode; value: number; index: number }> = ({ children, value, index }) => (
  <Box hidden={value !== index}>{value === index && children}</Box>
);

// ── Tabla header reutilizable ──────────────────────────────────────────────
const TH = { fontWeight: 700, fontSize: 11, textTransform: "uppercase" as const, letterSpacing: 0.5, color: "text.secondary", bgcolor: "grey.50" };

// ── Comparativo vs capacidad instalada ─────────────────────────────────────
// Denominadores del Excel de la entidad vs lo agendado en Zeus, agrupado por sede.
const NIVELES = [
  { min: 85, texto: "Óptima",  color: "#15803D", fondo: "#F0FDF4" },
  { min: 60, texto: "Buena",   color: "#1D4ED8", fondo: "#EFF6FF" },
  { min: 35, texto: "Baja",    color: "#B45309", fondo: "#FFFBEB" },
  { min: 0,  texto: "Crítica", color: "#B91C1C", fondo: "#FEF2F2" },
];
const nivel = (p: number) => NIVELES.find((n) => p >= n.min) ?? NIVELES[NIVELES.length - 1];
const COLOR_CONF = "#4C1D95";   // confirmados y atendidos
const COLOR_PEND = "#C4B5FD";   // agendados aún sin atender
const UNIDAD_TXT: Record<string, string> = { estudios: "Estudios", espacios: "Espacios", servicios: "Horas" };
const fmt = (v: number | null | undefined) => (v || v === 0 ? v.toLocaleString("es-CO") : "—");

const BarraUso: React.FC<{ conf: number; ag: number; cap: number }> = ({ conf, ag, cap }) => {
  const escala = Math.max(cap, ag, 1);
  const wConf = (Math.min(conf, ag) / escala) * 100;
  const wPend = (Math.max(ag - conf, 0) / escala) * 100;
  return (
    <Tooltip title={`${fmt(conf)} confirmados · ${fmt(Math.max(ag - conf, 0))} por atender · capacidad ${fmt(cap)}`}>
      <Box sx={{ position: "relative", height: 8, borderRadius: 4, bgcolor: "#F1F5F9", overflow: "hidden", display: "flex", gap: "2px" }}>
        <Box sx={{ width: `${wConf}%`, bgcolor: COLOR_CONF, borderRadius: "4px 0 0 4px" }} />
        <Box sx={{ width: `${wPend}%`, bgcolor: COLOR_PEND, borderRadius: wConf ? "0 4px 4px 0" : 4 }} />
      </Box>
    </Tooltip>
  );
};

const NivelOcupacion: React.FC<{ p: number }> = ({ p }) => {
  const n = nivel(p);
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, px: 1, py: 0.25, borderRadius: 1, bgcolor: n.fondo, minWidth: 92 }}>
      <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: n.color }} />
      <Typography sx={{ fontSize: 12, fontWeight: 700, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>{p.toFixed(1)}%</Typography>
      <Typography sx={{ fontSize: 11, color: n.color, fontWeight: 600 }}>{n.texto}</Typography>
    </Box>
  );
};

const ComparativoCapacidad: React.FC<{ filas: Comparativo[] }> = ({ filas }) => {
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [verOtros, setVerOtros] = useState(false);

  const conCap = filas.filter((f) => f.capacidad_excel > 0);
  const sinCap = filas.filter((f) => !f.capacidad_excel);
  const sumables = conCap.filter((f) => f.unidad !== "servicios");
  const tot = {
    cap: sumables.reduce((a, f) => a + f.capacidad_excel, 0),
    ag: sumables.reduce((a, f) => a + f.agendados, 0),
    conf: sumables.reduce((a, f) => a + f.confirmadas, 0),
    canc: sumables.reduce((a, f) => a + f.canceladas, 0),
    disp: sumables.reduce((a, f) => a + (f.disponibles ?? 0), 0),
  };
  const pGlobal = tot.cap ? (tot.ag / tot.cap) * 100 : 0;
  const criticos = conCap.filter((f) => (f.pct_ocupacion ?? 0) < 35).length;
  const sedes = Array.from(new Set(conCap.map((f) => f.sede))).sort();
  const NOMBRE_SEDE: Record<string, string> = { "01": "Sede 01", "02": "Sede 02 · Imágenes" };

  const th = { fontSize: 11, fontWeight: 600, color: "text.secondary", whiteSpace: "nowrap" as const, py: 1.25, borderBottom: "1px solid", borderColor: "divider", bgcolor: "background.paper" };
  const td = { fontSize: 13, fontVariantNumeric: "tabular-nums" as const, py: 1.25 };

  const Fila: React.FC<{ f: Comparativo; sub?: boolean }> = ({ f, sub }) => {
    const p = f.pct_ocupacion ?? 0;
    const tieneDesglose = (f.componentes?.length ?? 0) > 0;
    const abierto = !!abiertos[f.servicio];
    return (
      <TableRow hover sx={{ "& td": { borderColor: "#F1F5F9" } }}>
        <TableCell sx={{ pl: sub ? 6 : 2.5, py: 1.25 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            {tieneDesglose && (
              <IconButton size="small" sx={{ ml: -1, p: 0.25 }} onClick={() => setAbiertos({ ...abiertos, [f.servicio]: !abierto })}>
                <Typography sx={{ fontSize: 12, width: 14, color: "text.secondary", transform: abierto ? "rotate(90deg)" : "none", transition: "transform .15s" }}>▶</Typography>
              </IconButton>
            )}
            <Box>
              <Typography sx={{ fontSize: sub ? 12.5 : 13.5, fontWeight: sub ? 500 : 600, color: sub ? "text.secondary" : "text.primary" }}>{f.servicio}</Typography>
              {!sub && (
                <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
                  {UNIDAD_TXT[f.unidad] ?? f.unidad}
                  {tieneDesglose ? " · comparten consultorios, un solo denominador" : ""}
                </Typography>
              )}
            </Box>
          </Box>
        </TableCell>
        <TableCell align="right" sx={{ ...td, color: "text.secondary" }}>{sub ? "" : fmt(f.diario)}</TableCell>
        <TableCell align="right" sx={{ ...td, fontWeight: 600 }}>
          {sub ? "" : <Tooltip title={`Mensual: ${fmt(f.mensual)} · proporcional a los días del periodo`}><span>{fmt(f.capacidad_excel)}</span></Tooltip>}
        </TableCell>
        <TableCell align="right" sx={{ ...td, fontWeight: 700 }}>{fmt(f.agendados)}</TableCell>
        <TableCell align="right" sx={td}>{fmt(f.confirmadas)}</TableCell>
        <TableCell align="right" sx={{ ...td, color: "text.secondary" }}>{fmt(f.canceladas)}</TableCell>
        <TableCell align="right" sx={td}>{sub ? "" : fmt(f.disponibles)}</TableCell>
        <TableCell sx={{ py: 1.25, width: 180 }}>
          {!sub && f.capacidad_excel > 0 && <BarraUso conf={f.confirmadas} ag={f.agendados} cap={f.capacidad_excel} />}
        </TableCell>
        <TableCell sx={{ pr: 2.5, py: 1.25 }}>{!sub && f.capacidad_excel > 0 && <NivelOcupacion p={p} />}</TableCell>
      </TableRow>
    );
  };

  const Resumen: React.FC<{ titulo: string; valor: string; detalle?: string; color?: string }> = ({ titulo, valor, detalle, color }) => (
    <Box sx={{ flex: "1 1 180px", px: 2.5, py: 1.75, borderRight: "1px solid", borderColor: "divider", "&:last-child": { borderRight: 0 } }}>
      <Typography sx={{ fontSize: 11, color: "text.secondary", fontWeight: 600 }}>{titulo}</Typography>
      <Typography sx={{ fontSize: 22, fontWeight: 800, color: color ?? "text.primary", lineHeight: 1.3, fontVariantNumeric: "tabular-nums" }}>{valor}</Typography>
      {detalle && <Typography sx={{ fontSize: 11, color: "text.secondary" }}>{detalle}</Typography>}
    </Box>
  );

  return (
    <Box>
      {/* Resumen */}
      <Box sx={{ display: "flex", flexWrap: "wrap", borderBottom: "1px solid", borderColor: "divider" }}>
        <Resumen titulo="Capacidad del periodo" valor={fmt(tot.cap)} detalle="Estudios y espacios" />
        <Resumen titulo="Agendados" valor={fmt(tot.ag)} detalle={`${fmt(tot.conf)} confirmados y atendidos`} />
        <Resumen titulo="Ocupación global" valor={`${pGlobal.toFixed(1)}%`} detalle={nivel(pGlobal).texto} color={nivel(pGlobal).color} />
        <Resumen titulo="Espacios sin usar" valor={fmt(tot.disp)} detalle={`${fmt(tot.canc)} cancelados`} />
        <Resumen titulo="Servicios en nivel crítico" valor={String(criticos)} detalle={`de ${conCap.length} con capacidad`} color={criticos ? "#B91C1C" : undefined} />
      </Box>

      {/* Leyenda */}
      <Box sx={{ display: "flex", gap: 2.5, alignItems: "center", flexWrap: "wrap", px: 2.5, py: 1.25 }}>
        {[[COLOR_CONF, "Confirmados y atendidos"], [COLOR_PEND, "Agendados por atender"], ["#F1F5F9", "Capacidad libre"]].map(([c, t]) => (
          <Box key={t} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
            <Box sx={{ width: 12, height: 8, borderRadius: 1, bgcolor: c, border: c === "#F1F5F9" ? "1px solid #E2E8F0" : 0 }} />
            <Typography sx={{ fontSize: 11, color: "text.secondary" }}>{t}</Typography>
          </Box>
        ))}
        <Typography sx={{ fontSize: 11, color: "text.secondary", ml: "auto" }}>
          Ocupación = agendados ÷ capacidad · Óptima ≥ 85% · Buena ≥ 60% · Baja ≥ 35% · Crítica &lt; 35%
        </Typography>
      </Box>

      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell sx={{ ...th, pl: 2.5 }}>Servicio</TableCell>
              <TableCell sx={th} align="right">Diario</TableCell>
              <TableCell sx={th} align="right">Capacidad</TableCell>
              <TableCell sx={th} align="right">Agendados</TableCell>
              <TableCell sx={th} align="right">Confirmados</TableCell>
              <TableCell sx={th} align="right">Cancelados</TableCell>
              <TableCell sx={th} align="right">Disponibles</TableCell>
              <TableCell sx={th}>Uso de la capacidad</TableCell>
              <TableCell sx={{ ...th, pr: 2.5 }}>Ocupación</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {sedes.map((sede) => {
              const grupo = conCap.filter((f) => f.sede === sede).sort((a, b) => (b.pct_ocupacion ?? 0) - (a.pct_ocupacion ?? 0));
              return (
                <React.Fragment key={sede}>
                  <TableRow>
                    <TableCell colSpan={9} sx={{ pl: 2.5, py: 0.75, bgcolor: "#F8FAFC", borderColor: "divider" }}>
                      <Typography sx={{ fontSize: 11, fontWeight: 700, color: "#4C1D95", letterSpacing: 0.4 }}>
                        {NOMBRE_SEDE[sede] ?? `Sede ${sede}`} · {grupo.length} servicios
                      </Typography>
                    </TableCell>
                  </TableRow>
                  {grupo.map((f) => (
                    <React.Fragment key={f.servicio}>
                      <Fila f={f} />
                      {abiertos[f.servicio] && f.componentes.map((c) => (
                        <Fila key={c.servicio} sub f={{ ...f, ...c, componentes: [], capacidad_excel: 0, disponibles: null }} />
                      ))}
                    </React.Fragment>
                  ))}
                </React.Fragment>
              );
            })}
            <TableRow sx={{ "& td": { borderTop: "2px solid", borderColor: "divider", borderBottom: 0 } }}>
              <TableCell sx={{ pl: 2.5, py: 1.5 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 800 }}>Total</Typography>
                <Typography sx={{ fontSize: 11, color: "text.secondary" }}>Sin monitorizaciones (se miden en horas)</Typography>
              </TableCell>
              <TableCell align="right" sx={{ ...td, color: "text.secondary" }}>{fmt(sumables.reduce((a, f) => a + f.diario, 0))}</TableCell>
              <TableCell align="right" sx={{ ...td, fontWeight: 700 }}>{fmt(tot.cap)}</TableCell>
              <TableCell align="right" sx={{ ...td, fontWeight: 800 }}>{fmt(tot.ag)}</TableCell>
              <TableCell align="right" sx={{ ...td, fontWeight: 700 }}>{fmt(tot.conf)}</TableCell>
              <TableCell align="right" sx={{ ...td, color: "text.secondary" }}>{fmt(tot.canc)}</TableCell>
              <TableCell align="right" sx={{ ...td, fontWeight: 700 }}>{fmt(tot.disp)}</TableCell>
              <TableCell sx={{ py: 1.5 }}><BarraUso conf={tot.conf} ag={tot.ag} cap={tot.cap} /></TableCell>
              <TableCell sx={{ pr: 2.5, py: 1.5 }}><NivelOcupacion p={pGlobal} /></TableCell>
            </TableRow>
            {sinCap.length > 0 && (
              <TableRow>
                <TableCell colSpan={9} sx={{ pl: 2.5, py: 1, bgcolor: "#F8FAFC", borderBottom: 0 }}>
                  <Typography component="button" onClick={() => setVerOtros(!verOtros)}
                    sx={{ fontSize: 11, color: "text.secondary", fontWeight: 600, background: "none", border: 0, cursor: "pointer", p: 0 }}>
                    {verOtros ? "▾" : "▸"} {sinCap.length} servicios agendados sin capacidad en el Excel ({sinCap.map((f) => f.servicio.toLowerCase()).join(", ")})
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {verOtros && sinCap.map((f) => <Fila key={f.servicio} f={f} />)}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
};

// ── Componente principal ───────────────────────────────────────────────────
const DashboardCapacidadInstalada: React.FC = () => {
  const [datos, setDatos]               = useState<DatosCap | null>(null);
  const [cargando, setCargando]         = useState(false);
  const [error, setError]               = useState<string | null>(null);
  const [desde, setDesde]               = useState(primerDiaMes());
  const [hasta, setHasta]               = useState(hoy());
  const [tabActual, setTabActual]       = useState(0);
  const [medicoFiltro, setMedicoFiltro] = useState<string>("");

  const cargar = useCallback(async (d: string, h: string) => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetch(
        `${CONFIG.API_ENDPOINT}/gedocumental/capacidad-instalada/?desde=${d}&hasta=${h}`,
        { headers: { Authorization: `Token ${localStorage.getItem("token") || ""}` } }
      );
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "Error al cargar datos");
      setDatos(json);
      setMedicoFiltro("");
    } catch (err: any) {
      setError(err.message || "Error de conexión");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(desde, hasta); }, [desde, hasta, cargar]);

  const medicosUnicos = useMemo(() => {
    if (!datos) return [];
    const seen = new Set<string>();
    return datos.medicos
      .filter((m) => { const k = m.cod_medi; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.medico.localeCompare(b.medico));
  }, [datos]);

  const medicosFiltrados = useMemo(() => {
    if (!datos) return [];
    return medicoFiltro ? datos.medicos.filter((m) => m.cod_medi === medicoFiltro) : datos.medicos;
  }, [datos, medicoFiltro]);

  const serviciosFiltrados = useMemo(() => {
    if (!datos) return [];
    const rows = medicoFiltro ? datos.servicios.filter((s) => s.cod_medi === medicoFiltro) : datos.servicios;
    const agg: Record<string, Servicio> = {};
    rows.forEach((s) => {
      const k = `${s.asunto_id}-${s.id_sede}`;
      agg[k] = agg[k] ? { ...agg[k], agendados: agg[k].agendados + s.agendados } : { ...s };
    });
    return Object.values(agg).sort((a, b) => b.agendados - a.agendados);
  }, [datos, medicoFiltro]);

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 1400, mx: "auto" }}>
      {/* Header */}
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 2, mb: 3 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 800, color: "text.primary" }}>Capacidad Instalada</Typography>
          <Typography variant="body2" color="text.secondary">Ocupación real de agenda por consultorio, médico y servicio</Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
          {datos && medicosUnicos.length > 0 && (
            <FormControl size="small" sx={{ minWidth: 230 }}>
              <InputLabel>Médico</InputLabel>
              <Select value={medicoFiltro} label="Médico" onChange={(e: SelectChangeEvent) => setMedicoFiltro(e.target.value)}>
                <MenuItem value=""><em>Todos los médicos</em></MenuItem>
                {medicosUnicos.map((m) => (
                  <MenuItem key={m.cod_medi} value={m.cod_medi}>{m.medico}</MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          <TextField
            label="Desde"
            type="date"
            size="small"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            InputLabelProps={{ shrink: true }}
            inputProps={{ max: hasta }}
            sx={{ minWidth: 150 }}
          />
          <TextField
            label="Hasta"
            type="date"
            size="small"
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            InputLabelProps={{ shrink: true }}
            inputProps={{ min: desde, max: hoy() }}
            sx={{ minWidth: 150 }}
          />
          <Tooltip title="Recargar">
            <IconButton onClick={() => cargar(desde, hasta)} disabled={cargando} size="small">
              <RefreshIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      {cargando && <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}><CircularProgress size={36} /></Box>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {datos && !cargando && (() => {
        const alertas = generarAlertas(datos);
        return (
        <>
          {/* KPIs */}
          <Grid container spacing={2} sx={{ mb: 3 }}>
            {[
              { label: "Total programado", value: datos.resumen.total_programado, sub: `${fmtFecha(datos.fecha_ini)} – ${fmtFecha(datos.fecha_fin)}`, color: "#6D28D9" },
              { label: "Agendados",        value: datos.resumen.agendados,        sub: `${datos.resumen.pct_ocupacion}% de ocupación`, color: "#059669" },
              { label: "Disponibles",      value: datos.resumen.disponibles,      sub: `${pct(datos.resumen.disponibles, datos.resumen.total_programado)}% libre`, color: "#0EA5E9" },
              { label: "Bloqueados",       value: datos.resumen.bloqueados,       sub: `${pct(datos.resumen.bloqueados, datos.resumen.total_programado)}% del total`, color: "#F59E0B" },
            ].map((kpi) => (
              <Grid item xs={6} md={3} key={kpi.label}>
                <KpiCard {...kpi} />
              </Grid>
            ))}
          </Grid>

          {/* Alertas */}
          {alertas.length > 0 && (
            <Paper elevation={0} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, mb: 3, overflow: "hidden" }}>
              <Box sx={{ px: 2.5, py: 1.5, borderBottom: "1px solid", borderColor: "divider", bgcolor: "grey.50" }}>
                <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", color: "text.secondary" }}>
                  Alertas y recomendaciones — {fmtFecha(datos.fecha_ini)} al {fmtFecha(datos.fecha_fin)}
                </Typography>
              </Box>
              <Box sx={{ p: 2, display: "flex", flexDirection: "column", gap: 1 }}>
                {alertas.map((a, i) => (
                  <Alert key={i} severity={a.tipo} sx={{ alignItems: "flex-start", py: 0.5 }}>
                    <AlertTitle sx={{ fontWeight: 700, fontSize: 12, mb: 0.2 }}>{a.titulo}</AlertTitle>
                    <Typography sx={{ fontSize: 11 }}>{a.detalle}</Typography>
                  </Alert>
                ))}
              </Box>
            </Paper>
          )}

          {/* Panel con tabs */}
          <Paper elevation={0} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, overflow: "hidden" }}>
            <Box sx={{ borderBottom: "1px solid", borderColor: "divider", bgcolor: "grey.50", px: 1.5 }}>
              <Tabs
                value={tabActual}
                onChange={(_, v) => setTabActual(v)}
                sx={{
                  "& .MuiTab-root": { fontSize: 12, fontWeight: 600, textTransform: "none", minHeight: 44, px: 2 },
                  "& .Mui-selected": { color: "#6D28D9 !important" },
                  "& .MuiTabs-indicator": { bgcolor: "#6D28D9", height: 3 },
                }}
              >
                <Tab label="Comparativo vs Capacidad" />
                <Tab label={medicoFiltro ? "Médico seleccionado" : `Médicos (${medicosUnicos.length})`} />
                <Tab label={`Servicios (${serviciosFiltrados.length})`} />
                <Tab label="Desglose bloqueados / disponibles" />
              </Tabs>
            </Box>

            {/* Tab 0 — Comparativo capacidad Excel vs agenda sistema */}
            <TabPanel value={tabActual} index={0}>
              <ComparativoCapacidad filas={datos.comparativo} />
            </TabPanel>

            {/* Tab 1 — Médicos */}
            <TabPanel value={tabActual} index={1}>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow sx={{ "& th": TH }}>
                      <TableCell sx={{ pl: 2.5 }}>Médico</TableCell>
                      <TableCell>Consultorio</TableCell>
                      <TableCell align="center">Sede</TableCell>
                      <TableCell align="right">Slots prog.</TableCell>
                      <TableCell align="right">Agendados</TableCell>
                      <TableCell align="right">Disponibles</TableCell>
                      <TableCell align="right">Bloqueados</TableCell>
                      <TableCell sx={{ minWidth: 150, pr: 2.5 }}>Ocupación</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {medicosFiltrados.map((med, i) => {
                      const pm = pct(med.citas_agendadas, med.slots_totales);
                      return (
                        <TableRow key={i} hover>
                          <TableCell sx={{ pl: 2.5 }}>
                            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{med.medico}</Typography>
                            <Typography sx={{ fontSize: 10, color: "text.disabled" }}>{med.cod_medi}</Typography>
                          </TableCell>
                          <TableCell>
                            <Typography sx={{ fontSize: 12 }}>{med.consultorio}</Typography>
                          </TableCell>
                          <TableCell align="center">
                            <Chip label={sedeLabel(med.id_sede)} size="small" sx={{ fontSize: 10, fontWeight: 700, height: 20, ...sedeColor(med.id_sede) }} />
                          </TableCell>
                          <TableCell align="right">
                            <Typography sx={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{med.slots_totales.toLocaleString("es-CO")}</Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Typography sx={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{med.citas_agendadas.toLocaleString("es-CO")}</Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Typography sx={{ fontSize: 13, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>{med.slots_disponibles.toLocaleString("es-CO")}</Typography>
                          </TableCell>
                          <TableCell align="right">
                            {med.slots_bloqueados > 0
                              ? <Chip label={med.slots_bloqueados} size="small" sx={{ fontSize: 11, fontWeight: 700, height: 20, bgcolor: "#FEF3C7", color: "#B45309" }} />
                              : <Typography sx={{ fontSize: 12, color: "text.disabled" }}>—</Typography>
                            }
                          </TableCell>
                          <TableCell sx={{ pr: 2.5 }}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              <Box sx={{ flex: 1, minWidth: 80 }}>
                                <LinearProgress variant="determinate" value={Math.min(pm, 100)} color={colorOcupacion(pm)} sx={{ height: 7, borderRadius: 4, bgcolor: "grey.100" }} />
                              </Box>
                              <Typography sx={{ fontSize: 12, fontWeight: 700, minWidth: 36, fontVariantNumeric: "tabular-nums" }}>{pm}%</Typography>
                            </Box>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {medicosFiltrados.length === 0 && (
                      <TableRow><TableCell colSpan={8} align="center" sx={{ py: 4, color: "text.secondary" }}>Sin datos para este médico</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </TabPanel>

            {/* Tab 2 — Servicios */}
            <TabPanel value={tabActual} index={2}>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow sx={{ "& th": TH }}>
                      <TableCell sx={{ pl: 2.5 }}>Servicio</TableCell>
                      <TableCell align="center">Sede</TableCell>
                      <TableCell align="right">Citas agendadas</TableCell>
                      <TableCell sx={{ minWidth: 160, pr: 2.5 }}>Participación</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {serviciosFiltrados.map((svc, i) => {
                      const totalSvc = serviciosFiltrados.reduce((a, s) => a + s.agendados, 0);
                      const p2 = pct(svc.agendados, totalSvc);
                      return (
                        <TableRow key={i} hover>
                          <TableCell sx={{ pl: 2.5 }}>
                            <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{svc.servicio}</Typography>
                          </TableCell>
                          <TableCell align="center">
                            <Chip label={sedeLabel(svc.id_sede)} size="small" sx={{ fontSize: 10, fontWeight: 700, height: 20, ...sedeColor(svc.id_sede) }} />
                          </TableCell>
                          <TableCell align="right">
                            <Typography sx={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{svc.agendados.toLocaleString("es-CO")}</Typography>
                          </TableCell>
                          <TableCell sx={{ pr: 2.5 }}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              <Box sx={{ flex: 1, minWidth: 80 }}>
                                <LinearProgress variant="determinate" value={Math.min(p2, 100)} sx={{ height: 7, borderRadius: 4, bgcolor: "grey.100", "& .MuiLinearProgress-bar": { bgcolor: "#6D28D9" } }} />
                              </Box>
                              <Typography sx={{ fontSize: 12, fontWeight: 700, minWidth: 36, fontVariantNumeric: "tabular-nums" }}>{p2}%</Typography>
                            </Box>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {serviciosFiltrados.length === 0 && (
                      <TableRow><TableCell colSpan={4} align="center" sx={{ py: 4, color: "text.secondary" }}>Sin citas para este médico</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </TabPanel>

            {/* Tab 3 — Desglose */}
            <TabPanel value={tabActual} index={3}>
              <Grid container spacing={2} sx={{ p: 2 }}>
                <Grid item xs={12} md={6}>
                  <Paper elevation={0} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, overflow: "hidden" }}>
                    <Box sx={{ px: 2, py: 1.5, borderBottom: "1px solid", borderColor: "divider", bgcolor: "grey.50", borderLeft: "3px solid #F59E0B" }}>
                      <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", color: "text.secondary" }}>Bloqueados por día</Typography>
                    </Box>
                    <TableContainer sx={{ maxHeight: 380 }}>
                      <Table size="small" stickyHeader>
                        <TableHead>
                          <TableRow sx={{ "& th": TH }}>
                            <TableCell>Fecha</TableCell>
                            <TableCell>Consultorio</TableCell>
                            <TableCell>Médico</TableCell>
                            <TableCell align="right">Slots</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {datos.bloqueados_detalle.map((b, i) => (
                            <TableRow key={i} hover>
                              <TableCell><Typography sx={{ fontSize: 12, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{b.fecha}</Typography></TableCell>
                              <TableCell><Typography sx={{ fontSize: 12 }}>{b.consultorio}</Typography></TableCell>
                              <TableCell><Typography sx={{ fontSize: 12, color: "text.secondary" }}>{b.medico || "—"}</Typography></TableCell>
                              <TableCell align="right">
                                <Chip label={b.bloqueados} size="small" sx={{ fontSize: 11, fontWeight: 700, height: 20, bgcolor: "#FEF3C7", color: "#B45309" }} />
                              </TableCell>
                            </TableRow>
                          ))}
                          {datos.bloqueados_detalle.length === 0 && (
                            <TableRow><TableCell colSpan={4} align="center" sx={{ py: 3, color: "text.secondary" }}>Sin slots bloqueados</TableCell></TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Paper>
                </Grid>
                <Grid item xs={12} md={6}>
                  <Paper elevation={0} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, overflow: "hidden" }}>
                    <Box sx={{ px: 2, py: 1.5, borderBottom: "1px solid", borderColor: "divider", bgcolor: "grey.50", borderLeft: "3px solid #0EA5E9" }}>
                      <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", color: "text.secondary" }}>Disponibles por día</Typography>
                    </Box>
                    <TableContainer sx={{ maxHeight: 380 }}>
                      <Table size="small" stickyHeader>
                        <TableHead>
                          <TableRow sx={{ "& th": TH }}>
                            <TableCell>Fecha</TableCell>
                            <TableCell>Consultorio</TableCell>
                            <TableCell align="center">Sede</TableCell>
                            <TableCell align="right">Cupos</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {datos.disponibles_detalle.map((d, i) => (
                            <TableRow key={i} hover>
                              <TableCell><Typography sx={{ fontSize: 12, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{d.fecha}</Typography></TableCell>
                              <TableCell><Typography sx={{ fontSize: 12 }}>{d.consultorio}</Typography></TableCell>
                              <TableCell align="center">
                                <Chip label={sedeLabel(d.id_sede)} size="small" sx={{ fontSize: 10, fontWeight: 700, height: 20, ...sedeColor(d.id_sede) }} />
                              </TableCell>
                              <TableCell align="right">
                                <Chip label={d.disponibles} size="small" sx={{ fontSize: 11, fontWeight: 700, height: 20, bgcolor: "#E0F2FE", color: "#0284C7" }} />
                              </TableCell>
                            </TableRow>
                          ))}
                          {datos.disponibles_detalle.length === 0 && (
                            <TableRow><TableCell colSpan={4} align="center" sx={{ py: 3, color: "text.secondary" }}>Sin cupos disponibles</TableCell></TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Paper>
                </Grid>
              </Grid>
            </TabPanel>
          </Paper>
        </>
        );
      })()}
    </Box>
  );
};

export default DashboardCapacidadInstalada;
