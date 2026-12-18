import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, FormControl, Grid, IconButton,
  InputLabel, LinearProgress, MenuItem, Paper, Select, Tab, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { BarChart } from "@mui/x-charts/BarChart";
import { PieChart } from "@mui/x-charts/PieChart";
import CONFIG from "../../config/api.js";

// ── Tipos ──────────────────────────────────────────────────────────────────
type EstadoContrato = "critico" | "proximo" | "vencido" | "revisar_fecha" | "sin_fecha" | "vigente" | "indefinido";
type FiltroContrato = EstadoContrato | "regularizar" | "";
interface Contrato {
  iden_contrato: number; codigo: string; documento: string; nombre: string; email: string;
  tipo_contrato: string; aplica_vencimiento: boolean; cargo: string; centro_trabajo: string; jefe: string;
  fecha_inicio: string | null; fecha_vencimiento: string | null; fecha_vencimiento_zeus: string | null;
  ultimo_pago_nomina: string | null; prorroga_auto: boolean; prorrogas: number;
  estado: EstadoContrato; dias_restantes: number | null;
}
interface DatosContratos {
  corte: string; ventana: number;
  resumen: Record<EstadoContrato | "activos" | "termino_fijo" | "proximos" | "prorroga_auto" | "por_regularizar", number>;
  contratos: Contrato[];
}
interface Capacitacion {
  id: number | string; titulo: string; mes: string; mes_num: number | null; anio: number | null;
  categoria: string; area: string; modulo: string; destino: string;
  fecha_publicacion: string | null; fecha_limite: string | null; dias_para_limite: number | null;
  publicada: boolean; limite_pasado: boolean; por_vencer: boolean; nota_minima: number;
  convocados: number; presentaron: number; aprobados: number; pendientes: number;
  resultados_fuera_convocatoria: number;
  asistencia: number | null; aprobacion: number | null; cumplimiento: number | null; nota_promedio: number | null;
  pretest_promedio: number | null; reprobados: number; intentos: number; adherencia_grupos: AdherenciaGrupo[];
}
interface AdherenciaGrupo {
  grupo: string; color: string | null; convocados: number; aprobados: number; pendientes: number; cumplimiento: number | null;
}
type EnNomina = "activo" | "retirado" | "no_encontrado";
interface Colaborador {
  usuario: string; nombre: string; documento: string; cargo_intranet: string; area: string;
  cargo_nomina: string | null; en_nomina: EnNomina;
  convocadas: number; aprobadas: number; no_aprobadas: number; sin_presentar: number; vencidas: number;
}
interface DatosCapacitaciones {
  actualizado: string | null; generado: string; dias_por_vencer: number;
  capacitaciones: Capacitacion[]; colaboradores: Colaborador[]; activos_nomina_sin_usuario_intranet: number;
}
type EstadoConv = "aprobado" | "no_aprobado" | "sin_presentar" | "vencido";
interface Convocado {
  usuario: string; nombre: string; documento: string; cargo_intranet: string; area: string;
  cargo_nomina: string | null; en_nomina: EnNomina; estado: EstadoConv;
  nota_pretest: number | null; nota_postest: number | null; intentos: number | null;
  max_intentos: number | null; fecha: string | null;
}

// ── Constantes y formato ───────────────────────────────────────────────────
const AZUL = "#1F4E79";
const ESTADO_CONTRATO: Record<EstadoContrato, { label: string; color: string }> = {
  critico:    { label: "Vence ≤ 30 días",          color: "#C62828" },
  proximo:    { label: "Vence en la ventana",      color: "#EF6C00" },
  vencido:    { label: "Vencido",                  color: "#6A1B9A" },
  revisar_fecha: { label: "Fecha mal grabada en Zeus", color: "#AD1457" },
  sin_fecha:  { label: "Sin fecha de vencimiento", color: "#757575" },
  vigente:    { label: "Vigente",                  color: "#2E7D32" },
  indefinido: { label: "Indefinido",               color: "#1565C0" },
};
const ESTADO_CONV: Record<EstadoConv, { label: string; color: string }> = {
  aprobado:      { label: "Aprobó",              color: "#2E7D32" },
  no_aprobado:   { label: "No aprobó",           color: "#C62828" },
  sin_presentar: { label: "Sin presentar",       color: "#757575" },
  vencido:       { label: "Venció sin presentar", color: "#6A1B9A" },
};
const EN_NOMINA: Record<EnNomina, { label: string; color: string }> = {
  activo:        { label: "Activo en nómina",   color: "#2E7D32" },
  retirado:      { label: "Retirado en nómina", color: "#EF6C00" },
  no_encontrado: { label: "No está en nómina",  color: "#757575" },
};
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto",
  "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const pct = (v: number | null) =>
  v === null ? "—" : `${(v * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })}%`;
const fecha = (iso: string | null) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
const fechaHora = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso.length === 16 ? `${iso}:00-05:00` : iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" });
};
const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function pedir<T>(ruta: string): Promise<T> {
  const res = await fetch(`${CONFIG.API_ENDPOINT}/gestion-humana/${ruta}`, {
    headers: { Authorization: `Token ${localStorage.getItem("token") || ""}` },
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Error("No tiene permiso para ver Gestión Humana.");
  if (!res.ok) throw new Error(json.error || json.detail || "Error al consultar");
  return json as T;
}

// ── Componentes pequeños ───────────────────────────────────────────────────
const cardSx = { p: 2.5, borderRadius: 3, boxShadow: "0 2px 10px rgba(31,78,121,0.08)", height: "100%" };

const Kpi: React.FC<{ titulo: string; valor: string | number; detalle: string; color: string; onClick?: () => void }> =
  ({ titulo, valor, detalle, color, onClick }) => (
    <Paper onClick={onClick}
      sx={{ ...cardSx, borderBottom: `5px solid ${color}55`, cursor: onClick ? "pointer" : "default",
        "&:hover": onClick ? { boxShadow: "0 4px 16px rgba(31,78,121,0.18)" } : undefined }}>
      <Typography variant="body2" color="text.secondary">{titulo}</Typography>
      <Typography sx={{ fontSize: 34, fontWeight: 800, color, lineHeight: 1.3, my: 0.5 }}>{valor}</Typography>
      <Typography variant="body2" color="text.secondary">{detalle}</Typography>
    </Paper>
  );

const Etiqueta: React.FC<{ label: string; color: string }> = ({ label, color }) => (
  <Chip size="small" label={label}
    sx={{ bgcolor: `${color}18`, color, fontWeight: 700, border: `1px solid ${color}44` }} />
);

const Barra: React.FC<{ valor: number | null; color: string }> = ({ valor, color }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 110 }}>
    <LinearProgress variant="determinate" value={Math.min(100, (valor || 0) * 100)}
      sx={{ flex: 1, height: 7, borderRadius: 4, bgcolor: "#eef1f5", "& .MuiLinearProgress-bar": { bgcolor: color } }} />
    <Typography variant="body2" sx={{ width: 46, textAlign: "right" }}>{pct(valor)}</Typography>
  </Box>
);

const headSx = { "& th": { bgcolor: AZUL, color: "#fff", fontWeight: 700, whiteSpace: "nowrap" } };

// ── Pantalla ───────────────────────────────────────────────────────────────
const GestionHumana: React.FC = () => {
  const [tab, setTab] = useState(0);

  // Contratos
  const [corte, setCorte] = useState(hoyISO());
  const [ventana, setVentana] = useState(60);
  const [contratos, setContratos] = useState<DatosContratos | null>(null);
  const [errContratos, setErrContratos] = useState<string | null>(null);
  const [cargandoContratos, setCargandoContratos] = useState(false);
  const [filtroEstado, setFiltroEstado] = useState<FiltroContrato>("");
  const [busqueda, setBusqueda] = useState("");

  // Capacitaciones
  const [caps, setCaps] = useState<DatosCapacitaciones | null>(null);
  const [errCaps, setErrCaps] = useState<string | null>(null);
  const [cargandoCaps, setCargandoCaps] = useState(false);
  const [anio, setAnio] = useState<number | "">("");
  const [mes, setMes] = useState<number | "">("");
  const [soloPorVencer, setSoloPorVencer] = useState(false);
  const [detalle, setDetalle] = useState<{ cap: Capacitacion; convocados: Convocado[] } | null>(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [busquedaColab, setBusquedaColab] = useState("");
  const [capAdherencia, setCapAdherencia] = useState<string>("");

  const cargarContratos = useCallback(async () => {
    setCargandoContratos(true); setErrContratos(null);
    try { setContratos(await pedir<DatosContratos>(`contratos/?corte=${corte}&ventana=${ventana}`)); }
    catch (e: any) { setErrContratos(e.message); }
    finally { setCargandoContratos(false); }
  }, [corte, ventana]);

  const cargarCaps = useCallback(async () => {
    setCargandoCaps(true); setErrCaps(null);
    try {
      const d = await pedir<DatosCapacitaciones>("capacitaciones/");
      setCaps(d);
      const anios = d.capacitaciones.map((c) => c.anio).filter((a): a is number => !!a);
      if (anios.length) setAnio((prev) => (prev === "" ? Math.max(...anios) : prev));
    } catch (e: any) { setErrCaps(e.message); }
    finally { setCargandoCaps(false); }
  }, []);

  useEffect(() => { cargarContratos(); }, [cargarContratos]);
  useEffect(() => { cargarCaps(); }, [cargarCaps]);

  const abrirDetalle = async (cap: Capacitacion) => {
    setCargandoDetalle(true);
    setDetalle({ cap, convocados: [] });
    try {
      const d = await pedir<{ capacitacion: Capacitacion; convocados: Convocado[] }>(`capacitaciones/${cap.id}/`);
      setDetalle({ cap: d.capacitacion, convocados: d.convocados });
    } catch (e: any) { setErrCaps(e.message); setDetalle(null); }
    finally { setCargandoDetalle(false); }
  };

  // ── Derivados ──
  const contratosFiltrados = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    return (contratos?.contratos || []).filter((c) =>
      (!filtroEstado || c.estado === filtroEstado ||
        (filtroEstado === "regularizar" && (c.prorroga_auto || c.estado === "vencido" || c.estado === "revisar_fecha"))) &&
      (!q || sinTildes(`${c.nombre} ${c.documento} ${c.cargo} ${c.centro_trabajo} ${c.jefe}`).includes(q)));
  }, [contratos, filtroEstado, busqueda]);

  const aniosCaps = useMemo(() =>
    Array.from(new Set((caps?.capacitaciones || []).map((c) => c.anio).filter((a): a is number => !!a))).sort((a, b) => b - a),
  [caps]);

  const capsFiltradas = useMemo(() => (caps?.capacitaciones || []).filter((c) =>
    (!anio || c.anio === anio) && (!mes || c.mes_num === mes) && (!soloPorVencer || c.por_vencer)), [caps, anio, mes, soloPorVencer]);

  const totales = useMemo(() => {
    const pub = capsFiltradas.filter((c) => c.publicada);
    const s = (k: "convocados" | "presentaron" | "aprobados" | "reprobados" | "intentos") => pub.reduce((a, c) => a + c[k], 0);
    const conv = s("convocados"), pres = s("presentaron"), apr = s("aprobados");
    const conNota = pub.filter((c) => c.nota_promedio !== null && c.presentaron);
    const pesos = conNota.reduce((a, c) => a + c.presentaron, 0);
    return {
      cursos: pub.length, conv, pres, apr, rep: s("reprobados"), intentos: s("intentos"),
      sinPresentar: conv - pres, pendientes: conv - apr,
      promPost: pesos ? conNota.reduce((a, c) => a + (c.nota_promedio || 0) * c.presentaron, 0) / pesos : null,
      asistencia: conv ? pres / conv : null, aprobacion: pres ? apr / pres : null, cumplimiento: conv ? apr / conv : null,
    };
  }, [capsFiltradas]);

  const porVencer = (caps?.capacitaciones || []).filter((c) => c.por_vencer).length;

  // Cursos publicados con resultados para el comparativo y la adherencia
  const capsPublicadas = useMemo(() => capsFiltradas.filter((c) => c.publicada), [capsFiltradas]);
  const capsConNotas = useMemo(() =>
    capsPublicadas.filter((c) => c.pretest_promedio !== null || c.nota_promedio !== null), [capsPublicadas]);
  const capSelAdherencia = useMemo(() =>
    capsPublicadas.find((c) => String(c.id) === capAdherencia) || capsPublicadas[0] || null, [capsPublicadas, capAdherencia]);

  const colabFiltrados = useMemo(() => {
    const q = sinTildes(busquedaColab.trim());
    return (caps?.colaboradores || []).filter((p) =>
      !q || sinTildes(`${p.nombre} ${p.documento} ${p.cargo_nomina || ""} ${p.cargo_intranet} ${p.area}`).includes(q));
  }, [caps, busquedaColab]);

  const irAContratos = (estado: FiltroContrato) => { setFiltroEstado(estado); setTab(0); };

  // ── Render ──
  return (
    <Box sx={{ p: { xs: 1.5, md: 3 }, bgcolor: "#f5f7fb", minHeight: "100vh" }}>
      <Typography variant="h5" sx={{ fontWeight: 800, color: AZUL }}>Gestión Humana</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Contratos laborales desde Zeus Nómina y capacitaciones desde la Intranet. Solo consulta.
      </Typography>

      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid item xs={12} sm={6} md={3}>
          <Kpi titulo={`Contratos próximos (≤ ${contratos?.ventana ?? ventana} días)`} valor={contratos?.resumen.proximos ?? "—"}
            detalle={contratos ? `${contratos.resumen.critico} vencen en ≤ 30 días` : ""} color="#C62828"
            onClick={() => irAContratos("critico")} />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <Kpi titulo="Por regularizar en Zeus" valor={contratos?.resumen.por_regularizar ?? "—"}
            detalle={contratos ? `${contratos.resumen.prorroga_auto} prórrogas sin registrar · ${contratos.resumen.revisar_fecha} fechas mal grabadas · ${contratos.resumen.vencido} vencidos` : ""}
            color="#6A1B9A" onClick={() => irAContratos("regularizar")} />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <Kpi titulo={`Cursos por vencer (≤ ${caps?.dias_por_vencer ?? 30} días)`} valor={caps ? porVencer : "—"}
            detalle="Con personas pendientes de aprobar" color="#EF6C00"
            onClick={() => { setSoloPorVencer(true); setAnio(""); setMes(""); setTab(1); }} />
        </Grid>
        <Grid item xs={12} sm={6} md={3}>
          <Kpi titulo="Cumplimiento capacitaciones" valor={caps ? pct(totales.cumplimiento) : "—"}
            detalle={caps ? `${totales.apr} aprobados de ${totales.conv} convocados${anio ? ` · ${anio}` : ""}` : ""}
            color="#2E7D32" onClick={() => setTab(1)} />
        </Grid>
      </Grid>

      <Paper sx={{ borderRadius: 3, mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: 1 }}>
          <Tab label="Contratos laborales" />
          <Tab label="Capacitaciones" />
          <Tab label="Capacitaciones por colaborador" />
        </Tabs>
      </Paper>

      {/* ── Contratos ── */}
      {tab === 0 && (
        <Paper sx={{ ...cardSx, height: "auto" }}>
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center", mb: 2 }}>
            <TextField label="Fecha de corte" type="date" size="small" value={corte}
              onChange={(e) => e.target.value && setCorte(e.target.value)} InputLabelProps={{ shrink: true }} />
            <FormControl size="small" sx={{ minWidth: 150 }}>
              <InputLabel>Ventana</InputLabel>
              <Select label="Ventana" value={ventana} onChange={(e) => setVentana(Number(e.target.value))}>
                {[60, 90, 120, 180].map((v) => <MenuItem key={v} value={v}>{v} días</MenuItem>)}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 230 }}>
              <InputLabel>Estado</InputLabel>
              <Select label="Estado" value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value as FiltroContrato)}>
                <MenuItem value="">Todos ({contratos?.resumen.activos ?? 0})</MenuItem>
                <MenuItem value="regularizar">Por regularizar en Zeus ({contratos?.resumen.por_regularizar ?? 0})</MenuItem>
                {(Object.keys(ESTADO_CONTRATO) as EstadoContrato[]).map((k) => (
                  <MenuItem key={k} value={k}>{ESTADO_CONTRATO[k].label} ({contratos?.resumen[k] ?? 0})</MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField size="small" label="Buscar nombre, documento, cargo, jefe" value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)} sx={{ minWidth: 300, flex: 1 }} />
          </Box>
          {(filtroEstado === "regularizar" || filtroEstado === "vencido" || filtroEstado === "revisar_fecha") && (
            <Alert severity="info" sx={{ mb: 2 }}>
              <b>Prórroga sin registrar:</b> la fecha de Zeus ya pasó pero el contrato siguió recibiendo nómina, así que se
              prorrogó automáticamente (art. 46 CST: por el mismo término; si es menor a un año, después de tres prórrogas
              se renueva por un año). Se muestra el vencimiento proyectado; hay que registrar la prórroga en Zeus.{" "}
              <b>Fecha mal grabada:</b> inicio y vencimiento son el mismo día en Zeus.{" "}
              <b>Vencido:</b> la fecha pasó y no ha recibido nómina después de vencer.
            </Alert>
          )}
          {errContratos && <Alert severity="error" sx={{ mb: 2 }}>{errContratos}</Alert>}
          {cargandoContratos ? <Box sx={{ textAlign: "center", py: 6 }}><CircularProgress /></Box> : (
            <TableContainer sx={{ maxHeight: 620 }}>
              <Table size="small" stickyHeader>
                <TableHead sx={headSx}>
                  <TableRow>
                    <TableCell>Colaborador</TableCell><TableCell>Documento</TableCell><TableCell>Cargo</TableCell>
                    <TableCell>Centro de trabajo</TableCell><TableCell>Jefe</TableCell><TableCell>Tipo</TableCell>
                    <TableCell>Inicio</TableCell><TableCell>Vencimiento</TableCell><TableCell align="right">Días</TableCell>
                    <TableCell>Estado</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {contratosFiltrados.map((c) => (
                    <TableRow key={c.iden_contrato} hover>
                      <TableCell sx={{ fontWeight: 600 }}>{c.nombre}</TableCell>
                      <TableCell>{c.documento}</TableCell>
                      <TableCell>{c.cargo}</TableCell>
                      <TableCell>{c.centro_trabajo}</TableCell>
                      <TableCell>{c.jefe || "—"}</TableCell>
                      <TableCell>{c.tipo_contrato}</TableCell>
                      <TableCell>{fecha(c.fecha_inicio)}</TableCell>
                      <TableCell>
                        {c.aplica_vencimiento ? fecha(c.fecha_vencimiento) : "—"}
                        {c.prorroga_auto && (
                          <Typography variant="caption" display="block" color="text.secondary">
                            Zeus: {fecha(c.fecha_vencimiento_zeus)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700, color: ESTADO_CONTRATO[c.estado].color }}>
                        {c.dias_restantes ?? "—"}
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0.5 }}>
                          <Etiqueta {...ESTADO_CONTRATO[c.estado]} />
                          {c.prorroga_auto && (
                            <Tooltip title={`${c.prorrogas} prórroga(s) automática(s) desde la fecha de Zeus. Último pago de nómina: ${fecha(c.ultimo_pago_nomina)}`}>
                              <span><Etiqueta label="Prórroga sin registrar en Zeus" color="#6A1B9A" /></span>
                            </Tooltip>
                          )}
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!contratosFiltrados.length && (
                    <TableRow><TableCell colSpan={10} align="center">Sin contratos para el filtro</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>
      )}

      {/* ── Capacitaciones ── */}
      {tab === 1 && (
        <Paper sx={{ ...cardSx, height: "auto" }}>
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center", mb: 2 }}>
            <FormControl size="small" sx={{ minWidth: 120 }}>
              <InputLabel>Año</InputLabel>
              <Select label="Año" value={anio} onChange={(e) => setAnio(e.target.value as number | "")}>
                <MenuItem value="">Todos</MenuItem>
                {aniosCaps.map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 150 }}>
              <InputLabel>Mes</InputLabel>
              <Select label="Mes" value={mes} onChange={(e) => setMes(e.target.value as number | "")}>
                <MenuItem value="">Todos</MenuItem>
                {MESES.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
              </Select>
            </FormControl>
            <Chip label={`Solo por vencer (${porVencer})`} color={soloPorVencer ? "warning" : "default"}
              variant={soloPorVencer ? "filled" : "outlined"} onClick={() => setSoloPorVencer((v) => !v)} />
            <Box sx={{ flex: 1 }} />
            {caps?.actualizado && (
              <Typography variant="caption" color="text.secondary">Última actividad en la intranet: {caps.actualizado}</Typography>
            )}
          </Box>

          {caps && (
            <Grid container spacing={2} sx={{ mb: 2 }}>
              {[
                { t: "Asistencia", v: totales.asistencia, d: `${totales.pres} presentaron de ${totales.conv} convocados`, c: "#1565C0" },
                { t: "Aprobación", v: totales.aprobacion, d: `${totales.apr} aprobados de ${totales.pres} que presentaron`, c: "#6A1B9A" },
                { t: "Cumplimiento", v: totales.cumplimiento, d: `${totales.apr} aprobados de ${totales.conv} convocados`, c: "#2E7D32" },
              ].map((k) => (
                <Grid item xs={12} sm={6} md={4} key={k.t}>
                  <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                    <Typography variant="body2" color="text.secondary">{k.t} · {totales.cursos} cursos publicados</Typography>
                    <Typography sx={{ fontSize: 28, fontWeight: 800, color: k.c }}>{pct(k.v)}</Typography>
                    <Typography variant="caption" color="text.secondary">{k.d}</Typography>
                  </Paper>
                </Grid>
              ))}
              {[
                { t: "Intentos presentados", v: String(totales.intentos), d: "Evaluaciones registradas en la intranet", c: AZUL },
                { t: "Promedio post-test", v: totales.promPost === null ? "—" : `${Math.round(totales.promPost)} / 100`,
                  d: "Promedio de los convocados que presentaron", c: "#1565C0" },
                { t: "Personal pendiente", v: String(totales.pendientes),
                  d: `${totales.sinPresentar} sin presentar · ${totales.rep} no aprobaron`, c: "#EF6C00" },
              ].map((k) => (
                <Grid item xs={12} sm={6} md={4} key={k.t}>
                  <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                    <Typography variant="body2" color="text.secondary">{k.t}</Typography>
                    <Typography sx={{ fontSize: 28, fontWeight: 800, color: k.c }}>{k.v}</Typography>
                    <Typography variant="caption" color="text.secondary">{k.d}</Typography>
                  </Paper>
                </Grid>
              ))}
            </Grid>
          )}

          {caps && totales.conv > 0 && (
            <Grid container spacing={2} sx={{ mb: 2 }}>
              <Grid item xs={12} md={4}>
                <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, height: "100%" }}>
                  <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>Estado de cumplimiento</Typography>
                  <PieChart height={260}
                    series={[{
                      innerRadius: 55, paddingAngle: 1, cornerRadius: 3,
                      data: [
                        { id: 0, value: totales.apr, label: "Aprobados", color: "#2E7D32" },
                        { id: 1, value: totales.rep, label: "No aprobaron", color: "#C62828" },
                        { id: 2, value: totales.sinPresentar, label: "Sin presentar", color: "#EF6C00" },
                      ],
                    }]}
                    slotProps={{ legend: { direction: "row", position: { vertical: "bottom", horizontal: "middle" } } }}
                    margin={{ top: 10, bottom: 60, left: 10, right: 10 }} />
                </Paper>
              </Grid>
              <Grid item xs={12} md={8}>
                <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, height: "100%" }}>
                  <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>Comparativo pre-test vs post-test</Typography>
                  {capsConNotas.length ? (
                    <BarChart layout="horizontal" height={Math.max(220, capsConNotas.length * 38 + 70)}
                      yAxis={[{ scaleType: "band", data: capsConNotas.map((c) => c.titulo.length > 34 ? `${c.titulo.slice(0, 33)}…` : c.titulo) }]}
                      xAxis={[{ min: 0, max: 100 }]}
                      series={[
                        { data: capsConNotas.map((c) => c.pretest_promedio), label: "Pre-test", color: "#90A4AE" },
                        { data: capsConNotas.map((c) => c.nota_promedio), label: "Post-test", color: "#3949AB" },
                      ]}
                      margin={{ left: 230, right: 20, top: 40, bottom: 30 }}
                      slotProps={{ legend: { position: { vertical: "top", horizontal: "middle" } } }} />
                  ) : <Typography variant="body2" color="text.secondary">Sin evaluaciones presentadas.</Typography>}
                </Paper>
              </Grid>
              <Grid item xs={12}>
                <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                  <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap", mb: 1 }}>
                    <Typography sx={{ fontWeight: 700, color: AZUL }}>Adherencia por grupo</Typography>
                    <Box sx={{ flex: 1 }} />
                    <FormControl size="small" sx={{ minWidth: 320 }}>
                      <InputLabel>Capacitación</InputLabel>
                      <Select label="Capacitación" value={capSelAdherencia ? String(capSelAdherencia.id) : ""}
                        onChange={(e) => setCapAdherencia(String(e.target.value))}>
                        {capsPublicadas.map((c) => (
                          <MenuItem key={c.id} value={String(c.id)}>{c.titulo} ({c.mes}{c.anio ? ` ${c.anio}` : ""})</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Box>
                  {capSelAdherencia && capSelAdherencia.adherencia_grupos.length ? (
                    <Grid container spacing={2} alignItems="center">
                      <Grid item xs={12} md={7}>
                        <BarChart layout="horizontal"
                          height={Math.max(160, capSelAdherencia.adherencia_grupos.length * 40 + 60)}
                          yAxis={[{ scaleType: "band", data: capSelAdherencia.adherencia_grupos.map((g) => g.grupo) }]}
                          xAxis={[{ min: 0, max: 100, valueFormatter: (v: number) => `${v}%` }]}
                          series={[{ data: capSelAdherencia.adherencia_grupos.map((g) => Math.round((g.cumplimiento || 0) * 100)),
                            label: "Aprobados / convocados del grupo", color: "#2E7D32",
                            valueFormatter: (v: number | null) => `${v ?? 0}%` }]}
                          margin={{ left: 170, right: 20, top: 40, bottom: 30 }}
                          slotProps={{ legend: { hidden: true } }} />
                      </Grid>
                      <Grid item xs={12} md={5}>
                        <Table size="small">
                          <TableHead sx={headSx}>
                            <TableRow>
                              <TableCell>Grupo</TableCell><TableCell align="right">Aprobados</TableCell>
                              <TableCell align="right">Pendientes</TableCell><TableCell>Cumplimiento</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {capSelAdherencia.adherencia_grupos.map((g) => (
                              <TableRow key={g.grupo}>
                                <TableCell sx={{ fontWeight: 600 }}>{g.grupo}</TableCell>
                                <TableCell align="right">{g.aprobados} de {g.convocados}</TableCell>
                                <TableCell align="right" sx={{ color: g.pendientes ? "#C62828" : undefined, fontWeight: 700 }}>{g.pendientes}</TableCell>
                                <TableCell><Barra valor={g.cumplimiento} color="#2E7D32" /></TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </Grid>
                    </Grid>
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      {capSelAdherencia ? "Los convocados de este curso no pertenecen a ningún grupo de capacitación." : "Sin cursos publicados para el filtro."}
                    </Typography>
                  )}
                </Paper>
              </Grid>
            </Grid>
          )}

          {errCaps && <Alert severity="error" sx={{ mb: 2 }}>{errCaps}</Alert>}
          {cargandoCaps ? <Box sx={{ textAlign: "center", py: 6 }}><CircularProgress /></Box> : (
            <TableContainer sx={{ maxHeight: 620 }}>
              <Table size="small" stickyHeader>
                <TableHead sx={headSx}>
                  <TableRow>
                    <TableCell>Capacitación</TableCell><TableCell>Mes</TableCell><TableCell>Dirigida a</TableCell>
                    <TableCell>Fecha límite</TableCell><TableCell align="right">Convocados</TableCell>
                    <TableCell align="right">Presentaron</TableCell><TableCell align="right">Aprobados</TableCell>
                    <TableCell align="right">Pendientes</TableCell><TableCell>Asistencia</TableCell>
                    <TableCell>Aprobación</TableCell><TableCell>Cumplimiento</TableCell><TableCell align="right">Pre / Post</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {capsFiltradas.map((c) => (
                    <TableRow key={c.id} hover sx={{ cursor: "pointer", opacity: c.publicada ? 1 : 0.6 }} onClick={() => abrirDetalle(c)}>
                      <TableCell sx={{ fontWeight: 600, maxWidth: 280 }}>
                        {c.titulo}
                        <Box sx={{ display: "flex", gap: 0.5, mt: 0.5, flexWrap: "wrap" }}>
                          {c.categoria && <Chip size="small" label={c.categoria} variant="outlined" />}
                          {c.modulo === "estudios_sueno" && <Chip size="small" label="Estudios del sueño" variant="outlined" />}
                          {!c.publicada && <Chip size="small" label={`Programada ${fechaHora(c.fecha_publicacion)}`} />}
                        </Box>
                      </TableCell>
                      <TableCell>{c.mes} {c.anio ?? ""}</TableCell>
                      <TableCell sx={{ maxWidth: 180 }}>{c.destino}</TableCell>
                      <TableCell>
                        {fechaHora(c.fecha_limite)}
                        {c.por_vencer && <Box><Etiqueta label={`Faltan ${c.dias_para_limite} días`} color="#EF6C00" /></Box>}
                        {c.limite_pasado && c.pendientes > 0 && <Box><Etiqueta label="Cerrada con pendientes" color="#6A1B9A" /></Box>}
                      </TableCell>
                      <TableCell align="right">{c.convocados}</TableCell>
                      <TableCell align="right">{c.presentaron}</TableCell>
                      <TableCell align="right" sx={{ color: "#2E7D32", fontWeight: 700 }}>{c.aprobados}</TableCell>
                      <TableCell align="right" sx={{ color: c.pendientes ? "#C62828" : undefined, fontWeight: 700 }}>{c.pendientes}</TableCell>
                      <TableCell><Barra valor={c.asistencia} color="#1565C0" /></TableCell>
                      <TableCell><Barra valor={c.aprobacion} color="#6A1B9A" /></TableCell>
                      <TableCell><Barra valor={c.cumplimiento} color="#2E7D32" /></TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>{c.pretest_promedio ?? "—"} / <b>{c.nota_promedio ?? "—"}</b></TableCell>
                    </TableRow>
                  ))}
                  {!capsFiltradas.length && (
                    <TableRow><TableCell colSpan={12} align="center">Sin capacitaciones para el filtro</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>
      )}

      {/* ── Por colaborador ── */}
      {tab === 2 && (
        <Paper sx={{ ...cardSx, height: "auto" }}>
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center", mb: 2 }}>
            <TextField size="small" label="Buscar nombre, documento, cargo, área" value={busquedaColab}
              onChange={(e) => setBusquedaColab(e.target.value)} sx={{ minWidth: 320 }} />
            <Box sx={{ flex: 1 }} />
            {caps && caps.activos_nomina_sin_usuario_intranet > 0 && (
              <Tooltip title="Empleados con contrato activo en Zeus Nómina cuyo documento no aparece en ningún usuario de la intranet. No pueden recibir capacitaciones.">
                <Chip color="warning" variant="outlined"
                  label={`${caps.activos_nomina_sin_usuario_intranet} activos en nómina sin usuario en la intranet`} />
              </Tooltip>
            )}
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
            Todas las capacitaciones publicadas, de todos los años. El cruce con nómina es por número de documento.
          </Typography>
          {errCaps && <Alert severity="error" sx={{ mb: 2 }}>{errCaps}</Alert>}
          <TableContainer sx={{ maxHeight: 620 }}>
            <Table size="small" stickyHeader>
              <TableHead sx={headSx}>
                <TableRow>
                  <TableCell>Colaborador</TableCell><TableCell>Documento</TableCell><TableCell>Cargo (nómina)</TableCell>
                  <TableCell>Área (intranet)</TableCell><TableCell>Nómina</TableCell>
                  <TableCell align="right">Convocadas</TableCell><TableCell align="right">Aprobadas</TableCell>
                  <TableCell align="right">No aprobadas</TableCell><TableCell align="right">Sin presentar</TableCell>
                  <TableCell align="right">Vencidas</TableCell><TableCell>Cumplimiento</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {colabFiltrados.map((p) => (
                  <TableRow key={p.usuario} hover>
                    <TableCell sx={{ fontWeight: 600 }}>{p.nombre}</TableCell>
                    <TableCell>{p.documento || "—"}</TableCell>
                    <TableCell>{p.cargo_nomina || p.cargo_intranet || "—"}</TableCell>
                    <TableCell>{p.area || "—"}</TableCell>
                    <TableCell><Etiqueta {...EN_NOMINA[p.en_nomina]} /></TableCell>
                    <TableCell align="right">{p.convocadas}</TableCell>
                    <TableCell align="right" sx={{ color: "#2E7D32", fontWeight: 700 }}>{p.aprobadas}</TableCell>
                    <TableCell align="right">{p.no_aprobadas}</TableCell>
                    <TableCell align="right">{p.sin_presentar}</TableCell>
                    <TableCell align="right" sx={{ color: p.vencidas ? "#6A1B9A" : undefined, fontWeight: 700 }}>{p.vencidas}</TableCell>
                    <TableCell><Barra valor={p.convocadas ? p.aprobadas / p.convocadas : null} color="#2E7D32" /></TableCell>
                  </TableRow>
                ))}
                {!colabFiltrados.length && (
                  <TableRow><TableCell colSpan={11} align="center">Sin colaboradores</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {/* ── Detalle de una capacitación ── */}
      <Dialog open={!!detalle} onClose={() => setDetalle(null)} maxWidth="lg" fullWidth>
        {detalle && (
          <>
            <DialogTitle sx={{ pr: 6 }}>
              <Typography sx={{ fontWeight: 800, color: AZUL, fontSize: 18 }}>{detalle.cap.titulo}</Typography>
              <Typography variant="body2" color="text.secondary">
                {detalle.cap.mes} {detalle.cap.anio ?? ""} · Dirigida a: {detalle.cap.destino} · Límite: {fechaHora(detalle.cap.fecha_limite)} ·
                Nota mínima {detalle.cap.nota_minima}
              </Typography>
              <IconButton onClick={() => setDetalle(null)} sx={{ position: "absolute", right: 8, top: 8 }}><CloseIcon /></IconButton>
            </DialogTitle>
            <DialogContent dividers>
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 2 }}>
                <Chip label={`${detalle.cap.convocados} convocados`} />
                <Chip label={`Asistencia ${pct(detalle.cap.asistencia)}`} sx={{ color: "#1565C0" }} variant="outlined" />
                <Chip label={`Aprobación ${pct(detalle.cap.aprobacion)}`} sx={{ color: "#6A1B9A" }} variant="outlined" />
                <Chip label={`Cumplimiento ${pct(detalle.cap.cumplimiento)}`} sx={{ color: "#2E7D32" }} variant="outlined" />
                {detalle.cap.resultados_fuera_convocatoria > 0 && (
                  <Tooltip title="Personas que presentaron la evaluación sin estar convocadas (p. ej. administradores). No suman a los indicadores.">
                    <Chip label={`${detalle.cap.resultados_fuera_convocatoria} resultado(s) fuera de la convocatoria`} variant="outlined" />
                  </Tooltip>
                )}
              </Box>
              {cargandoDetalle ? <Box sx={{ textAlign: "center", py: 4 }}><CircularProgress /></Box> : (
                <TableContainer sx={{ maxHeight: 520 }}>
                  <Table size="small" stickyHeader>
                    <TableHead sx={headSx}>
                      <TableRow>
                        <TableCell>Colaborador</TableCell><TableCell>Documento</TableCell><TableCell>Cargo (nómina)</TableCell>
                        <TableCell>Área</TableCell><TableCell>Nómina</TableCell><TableCell>Estado</TableCell>
                        <TableCell align="right">Pre-test</TableCell><TableCell align="right">Post-test</TableCell>
                        <TableCell align="right">Intentos</TableCell><TableCell>Último intento</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {detalle.convocados.map((x) => (
                        <TableRow key={x.usuario} hover>
                          <TableCell sx={{ fontWeight: 600 }}>{x.nombre}</TableCell>
                          <TableCell>{x.documento || "—"}</TableCell>
                          <TableCell>{x.cargo_nomina || x.cargo_intranet || "—"}</TableCell>
                          <TableCell>{x.area || "—"}</TableCell>
                          <TableCell><Etiqueta {...EN_NOMINA[x.en_nomina]} /></TableCell>
                          <TableCell><Etiqueta {...ESTADO_CONV[x.estado]} /></TableCell>
                          <TableCell align="right">{x.nota_pretest ?? "—"}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700 }}>{x.nota_postest ?? "—"}</TableCell>
                          <TableCell align="right">{x.intentos != null ? `${x.intentos}/${x.max_intentos ?? 3}` : "—"}</TableCell>
                          <TableCell>{fechaHora(x.fecha)}</TableCell>
                        </TableRow>
                      ))}
                      {!detalle.convocados.length && (
                        <TableRow><TableCell colSpan={10} align="center">Nadie convocado</TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </DialogContent>
          </>
        )}
      </Dialog>
    </Box>
  );
};

export default GestionHumana;
