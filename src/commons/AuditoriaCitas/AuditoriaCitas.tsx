import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Chip, CircularProgress, FormControl, Grid, IconButton, InputLabel,
  MenuItem, Paper, Select, Snackbar, Tab, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from "@mui/material";
import SaveIcon from "@mui/icons-material/Save";
import { BarChart } from "@mui/x-charts/BarChart";
import { PieChart } from "@mui/x-charts/PieChart";
import CONFIG from "../../config/api.js";

// ── Tipos ──────────────────────────────────────────────────────────────────
type SegCita = "SIN_AUDITAR" | "EN_GESTION" | "AUDITADA";
type Resultado = "" | "CONFIRMADA" | "REPROGRAMADA" | "CANCELADA" | "PENDIENTE";
interface Catalogo {
  seguimientos: [SegCita, string][];
  resultados: [Exclude<Resultado, "">, string][];
  motivos: Record<string, [string, string][]>;
}
interface Auditoria {
  seguimiento: SegCita; resultado: Resultado; motivo: string; observacion: string;
  usuario: string; usuario_creo: string; fecha: string | null;
}
type EstadoCita = "atendida" | "confirmada" | "programada" | "incumplida" | "cancelada" | "sin_estado";
interface Cita {
  cita_id: number; hora: string; estado: string; estado_cita: EstadoCita; tipo_id: string; documento: string;
  paciente: string; telefono: string; entidad: string; contrato: string; servicio: string;
  observacion_cita: string; medico: string; cups: { cups: string; nombre: string }[]; auditoria: Auditoria | null;
}
interface Agenda {
  fecha: string; cod_medico: number; medico: string; usuario: string; catalogo: Catalogo;
  citas: Cita[];
}
interface MedicoDia { cod_medico: number; nombre: string; citas: number; canceladas: number; auditadas: number }
interface Borrador { seguimiento: SegCita; resultado: Resultado; motivo: string; observacion: string }
interface Conteo { citas: number; auditadas: number; en_gestion: number; confirmadas: number; reprogramadas: number; canceladas: number; agendas: number; agendas_completas: number; cobertura: number | null }
interface Indicadores {
  desde: string; hasta: string; usuarios: string[]; catalogo: Catalogo;
  resumen: {
    citas: number; auditadas: number; en_gestion: number; sin_auditar: number; cobertura: number | null;
    confirmada: number; reprogramada: number; cancelada: number; pendiente: number; tasa_novedad: number | null;
    agendas: number; agendas_completas: number; agendas_parciales: number; agendas_sin_auditar: number; auditores: number;
  };
  resultados: { resultado: Exclude<Resultado, "">; label: string; cantidad: number; pct: number | null }[];
  motivos: { resultado: Exclude<Resultado, "">; motivo: string; label: string; cantidad: number; pct: number | null }[];
  por_dia: (Conteo & { fecha: string })[];
  por_medico: (Conteo & { cod_medico: number; medico: string })[];
  por_usuario: { usuario: string; auditadas: number; en_gestion: number; reprogramadas: number; canceladas: number; dias_con_auditoria: number; agendas: number }[];
  novedades: { cita_id: number; fecha_cita: string; medico: string; paciente: string; documento: string; entidad: string; servicio: string; resultado: Exclude<Resultado, "">; motivo: string; observacion: string; usuario: string; fecha: string | null }[];
}

// ── Constantes y formato ───────────────────────────────────────────────────
const AZUL = "#1F4E79";
const BASE = `${CONFIG.API_ENDPOINT}/gestion-facturacion/auditoria-citas`;
const ESTADO: Record<EstadoCita, { label: string; color: string }> = {
  atendida:   { label: "Atendida",   color: "#2E7D32" },
  confirmada: { label: "Confirmada", color: "#1565C0" },
  programada: { label: "Programada", color: "#455A64" },
  incumplida: { label: "Incumplida", color: "#EF6C00" },
  cancelada:  { label: "Cancelada",  color: "#9E9E9E" },
  sin_estado: { label: "Sin estado", color: "#757575" },
};
const SEG: Record<SegCita, { label: string; color: string }> = {
  SIN_AUDITAR: { label: "Sin auditar", color: "#757575" },
  EN_GESTION:  { label: "En gestión",  color: "#F9A825" },
  AUDITADA:    { label: "Auditada",    color: "#2E7D32" },
};
const RES: Record<Exclude<Resultado, "">, { label: string; color: string }> = {
  CONFIRMADA:   { label: "Confirmada",           color: "#2E7D32" },
  REPROGRAMADA: { label: "Reprogramada",         color: "#EF6C00" },
  CANCELADA:    { label: "Cancelada",            color: "#C62828" },
  PENDIENTE:    { label: "Pendiente de gestión", color: "#7E57C2" },
};
const DEFINITIVOS: Resultado[] = ["CONFIRMADA", "REPROGRAMADA", "CANCELADA"];

const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${(v * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })}%`;
const fecha = (iso: string | null) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}${iso.length > 10 ? ` ${iso.slice(11, 16)}` : ""}`;
};
const hoyISO = (delta = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const headers = () => ({ Authorization: `Token ${localStorage.getItem("token") || ""}`, "Content-Type": "application/json" });

async function pedir<T>(ruta: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}/${ruta}`, body === undefined
    ? { headers: headers() }
    : { method: "POST", headers: headers(), body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Error("No tiene permiso para la auditoría de citas.");
  if (!res.ok) throw new Error(json.error || json.detail || "Error al consultar");
  return json as T;
}

const borradorDe = (c: Cita): Borrador => ({
  seguimiento: c.auditoria?.seguimiento || "SIN_AUDITAR",
  resultado: c.auditoria?.resultado || "",
  motivo: c.auditoria?.motivo || "",
  observacion: c.auditoria?.observacion || "",
});
const igual = (a: Borrador, b: Borrador) =>
  a.seguimiento === b.seguimiento && a.resultado === b.resultado && a.motivo === b.motivo &&
  a.observacion.trim() === b.observacion.trim();

/** Mismas reglas que el backend (views_auditoria_citas.validar). */
const validar = (b: Borrador, cat: Catalogo | undefined): string | null => {
  if (b.seguimiento === "SIN_AUDITAR") return b.resultado ? "Una cita sin auditar no lleva resultado" : null;
  if (b.seguimiento === "AUDITADA" && !DEFINITIVOS.includes(b.resultado)) return "Escoja Confirmada, Reprogramada o Cancelada";
  if (b.seguimiento === "EN_GESTION" && DEFINITIVOS.includes(b.resultado)) return "Con resultado definitivo el seguimiento es Auditada";
  const motivos = (b.resultado && cat?.motivos[b.resultado]) || [];
  if (motivos.length && !motivos.some(([k]) => k === b.motivo)) return "Escoja el motivo";
  if ((b.motivo === "OTRO" || b.resultado === "PENDIENTE") && !b.observacion.trim()) return "Escriba la observación";
  return null;
};

/** Al cambiar un campo se ajustan los otros para que el registro quede coherente. */
const ajustar = (b: Borrador, cambio: Partial<Borrador>, cat: Catalogo | undefined): Borrador => {
  const n = { ...b, ...cambio };
  if (cambio.resultado !== undefined) {
    if (DEFINITIVOS.includes(n.resultado)) n.seguimiento = "AUDITADA";
    else if (n.resultado === "PENDIENTE") n.seguimiento = "EN_GESTION";
    else n.seguimiento = "SIN_AUDITAR";
    const motivos = (n.resultado && cat?.motivos[n.resultado]) || [];
    if (!motivos.some(([k]) => k === n.motivo)) n.motivo = n.resultado === "CONFIRMADA" ? "BIEN_AGENDADA" : "";
  }
  if (cambio.seguimiento !== undefined) {
    if (n.seguimiento === "SIN_AUDITAR") { n.resultado = ""; n.motivo = ""; }
    if (n.seguimiento === "EN_GESTION" && n.resultado !== "PENDIENTE") { n.resultado = "PENDIENTE"; n.motivo = ""; }
    if (n.seguimiento === "AUDITADA" && !DEFINITIVOS.includes(n.resultado)) { n.resultado = "CONFIRMADA"; n.motivo = "BIEN_AGENDADA"; }
  }
  return n;
};

const Punto: React.FC<{ color: string }> = ({ color }) => (
  <Box component="span" sx={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", bgcolor: color, mr: 0.75, flexShrink: 0 }} />
);

// ── Componentes pequeños ───────────────────────────────────────────────────
const cardSx = { p: 2.5, borderRadius: 3, boxShadow: "0 2px 10px rgba(31,78,121,0.08)" };
const SEL_SX = { fontSize: 13, "& .MuiSelect-select": { py: 0.6, display: "flex", alignItems: "center" } };
const headSx = { "& th": { bgcolor: AZUL, color: "#fff", fontWeight: 700, whiteSpace: "nowrap" } };

const Kpi: React.FC<{ titulo: string; valor: string | number; detalle?: string; color: string }> = ({ titulo, valor, detalle, color }) => (
  <Paper sx={{ ...cardSx, height: "100%", borderBottom: `5px solid ${color}55` }}>
    <Typography variant="body2" color="text.secondary">{titulo}</Typography>
    <Typography sx={{ fontSize: 30, fontWeight: 800, color, lineHeight: 1.3, my: 0.5 }}>{valor}</Typography>
    {detalle && <Typography variant="body2" color="text.secondary">{detalle}</Typography>}
  </Paper>
);

// ── Pantalla ───────────────────────────────────────────────────────────────
const AuditoriaCitas: React.FC = () => {
  const usuarioLocal = (() => {
    const u = JSON.parse(localStorage.getItem("userData") || "{}");
    return u?.nombre || u?.username || "";
  })();
  const [tab, setTab] = useState(0);
  const [aviso, setAviso] = useState<{ tipo: "success" | "error"; texto: string } | null>(null);

  // Agenda
  const [dia, setDia] = useState(hoyISO());
  const [medicos, setMedicos] = useState<MedicoDia[]>([]);
  const [codMedico, setCodMedico] = useState<number | "">("");
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [borradores, setBorradores] = useState<Record<number, Borrador>>({});
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [ocultarCanceladas, setOcultarCanceladas] = useState(true);
  const [soloPendientes, setSoloPendientes] = useState(false);

  // Indicadores
  const [desde, setDesde] = useState(hoyISO(-29));
  const [hasta, setHasta] = useState(hoyISO());
  const [indMedico, setIndMedico] = useState<number | "">("");
  const [indUsuario, setIndUsuario] = useState("");
  const [ind, setInd] = useState<Indicadores | null>(null);
  const [cargandoInd, setCargandoInd] = useState(false);
  const [errInd, setErrInd] = useState<string | null>(null);

  // ── Carga ──
  const cargarMedicos = useCallback(async () => {
    try {
      const d = await pedir<{ medicos: MedicoDia[] }>(`medicos/?fecha=${dia}`);
      setMedicos(d.medicos);
      setCodMedico((prev) => (prev !== "" && d.medicos.some((m) => m.cod_medico === prev) ? prev : ""));
    } catch (e: any) { setError(e.message); }
  }, [dia]);

  const cargarAgenda = useCallback(async () => {
    if (codMedico === "") { setAgenda(null); return; }
    setCargando(true); setError(null);
    try {
      const d = await pedir<Agenda>(`agenda/?fecha=${dia}&cod_medico=${codMedico}`);
      setAgenda(d);
      setBorradores(Object.fromEntries(d.citas.map((c) => [c.cita_id, borradorDe(c)])));
    } catch (e: any) { setError(e.message); }
    finally { setCargando(false); }
  }, [dia, codMedico]);

  const cargarInd = useCallback(async () => {
    setCargandoInd(true); setErrInd(null);
    try {
      const q = new URLSearchParams({ desde, hasta });
      if (indMedico !== "") q.set("cod_medico", String(indMedico));
      if (indUsuario) q.set("usuario", indUsuario);
      setInd(await pedir<Indicadores>(`indicadores/?${q.toString()}`));
    } catch (e: any) { setErrInd(e.message); }
    finally { setCargandoInd(false); }
  }, [desde, hasta, indMedico, indUsuario]);

  useEffect(() => { cargarMedicos(); }, [cargarMedicos]);
  useEffect(() => { cargarAgenda(); }, [cargarAgenda]);
  useEffect(() => { if (tab === 1) cargarInd(); }, [tab, cargarInd]);

  // ── Edición ──
  const catalogo = agenda?.catalogo;
  const cambiar = (id: number, cambio: Partial<Borrador>) =>
    setBorradores((b) => ({ ...b, [id]: ajustar(b[id], cambio, catalogo) }));

  const pendientesDeGuardar = useMemo(() =>
    (agenda?.citas || []).filter((c) => borradores[c.cita_id] && !igual(borradores[c.cita_id], borradorDe(c))),
  [agenda, borradores]);

  const guardar = async (c: Cita): Promise<boolean> => {
    const b = borradores[c.cita_id];
    if (!b || !agenda) return false;
    const err = validar(b, catalogo);
    if (err) {
      setAviso({ tipo: "error", texto: `Cita ${c.hora} (${c.paciente}): ${err.toLowerCase()}.` });
      return false;
    }
    setGuardando((g) => ({ ...g, [c.cita_id]: true }));
    try {
      const r = await pedir<{ auditoria: Auditoria }>("guardar/", {
        cita_id: c.cita_id, fecha: agenda.fecha, cod_medico: agenda.cod_medico, ...b,
      });
      setAgenda((a) => a && {
        ...a,
        citas: a.citas.map((x) => (x.cita_id === c.cita_id ? { ...x, auditoria: r.auditoria } : x)),
      });
      return true;
    } catch (e: any) {
      setAviso({ tipo: "error", texto: e.message });
      return false;
    } finally {
      setGuardando((g) => ({ ...g, [c.cita_id]: false }));
    }
  };

  const guardarTodo = async () => {
    let ok = 0;
    const invalidas = pendientesDeGuardar.filter((c) => validar(borradores[c.cita_id], catalogo));
    for (const c of pendientesDeGuardar.filter((x) => !invalidas.includes(x))) {
      // eslint-disable-next-line no-await-in-loop
      if (await guardar(c)) ok += 1;
    }
    if (invalidas.length) {
      setAviso({ tipo: "error", texto: `${ok} guardada(s). ${invalidas.length} sin guardar: complete motivo u observación (filas en amarillo).` });
    } else if (ok) setAviso({ tipo: "success", texto: `${ok} cita(s) guardada(s)` });
    cargarMedicos();
  };

  /** Las citas que siguen "Sin auditar" quedan Auditada → Confirmada → Bien agendada (sin guardar aún). */
  const confirmarSinNovedad = () => {
    (agenda?.citas || []).forEach((c) => {
      if (c.estado_cita === "cancelada") return;
      const b = borradores[c.cita_id];
      if (b && b.seguimiento === "SIN_AUDITAR") cambiar(c.cita_id, { resultado: "CONFIRMADA" });
    });
  };

  // ── Derivados ──
  const resumen = useMemo(() => {
    const citas = agenda?.citas || [];
    const activas = citas.filter((c) => c.estado_cita !== "cancelada");
    const seg = (s: SegCita) => activas.filter((c) => (c.auditoria?.seguimiento || "SIN_AUDITAR") === s).length;
    const res = (r: Resultado) => activas.filter((c) => c.auditoria?.resultado === r).length;
    return {
      activas: activas.length, canceladas: citas.length - activas.length,
      auditadas: seg("AUDITADA"), en_gestion: seg("EN_GESTION"), sin_auditar: seg("SIN_AUDITAR"),
      reprogramadas: res("REPROGRAMADA"), canceladas_aud: res("CANCELADA"),
    };
  }, [agenda]);

  const citasVisibles = useMemo(() => (agenda?.citas || []).filter((c) =>
    (!ocultarCanceladas || c.estado_cita !== "cancelada") &&
    (!soloPendientes || c.auditoria?.seguimiento !== "AUDITADA")), [agenda, ocultarCanceladas, soloPendientes]);

  // ── Render ──
  return (
    <Box sx={{ p: { xs: 1.5, md: 3 }, bgcolor: "#f5f7fb", minHeight: "100vh" }}>
      <Box sx={{ display: "flex", alignItems: "flex-end", flexWrap: "wrap", gap: 1, mb: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h5" sx={{ fontWeight: 800, color: AZUL }}>Auditoría de citas</Typography>
          <Typography variant="body2" color="text.secondary">
            Auditoría diaria de la agenda por médico. Las citas se leen de Zeus; el seguimiento queda a nombre del usuario que audita.
          </Typography>
        </Box>
        <Chip color="primary" variant="outlined" label={`Auditando como: ${agenda?.usuario || usuarioLocal || "—"}`} />
      </Box>

      <Paper sx={{ borderRadius: 3, mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: 1 }}>
          <Tab label="Agenda" />
          <Tab label="Indicadores" />
        </Tabs>
      </Paper>

      {/* ── Agenda ── */}
      {tab === 0 && (
        <Paper sx={cardSx}>
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center", mb: 2 }}>
            <TextField label="Día" type="date" size="small" value={dia}
              onChange={(e) => e.target.value && setDia(e.target.value)} InputLabelProps={{ shrink: true }} />
            <FormControl size="small" sx={{ minWidth: 380 }}>
              <InputLabel>Médico</InputLabel>
              <Select label="Médico" value={codMedico} onChange={(e) => setCodMedico(e.target.value as number | "")}>
                {!medicos.length && <MenuItem value="" disabled>Sin agenda ese día</MenuItem>}
                {medicos.map((m) => {
                  const activas = m.citas - m.canceladas;
                  return (
                    <MenuItem key={m.cod_medico} value={m.cod_medico}>
                      <Box sx={{ display: "flex", justifyContent: "space-between", width: "100%", gap: 2 }}>
                        <span>{m.nombre}</span>
                        <Typography variant="caption" sx={{ color: activas && m.auditadas >= activas ? "#2E7D32" : "text.secondary", fontWeight: 700 }}>
                          {m.auditadas}/{activas} auditadas
                        </Typography>
                      </Box>
                    </MenuItem>
                  );
                })}
              </Select>
            </FormControl>
            <Chip label="Ocultar canceladas" color={ocultarCanceladas ? "primary" : "default"}
              variant={ocultarCanceladas ? "filled" : "outlined"} onClick={() => setOcultarCanceladas((v) => !v)} />
            <Chip label="Ocultar auditadas" color={soloPendientes ? "warning" : "default"}
              variant={soloPendientes ? "filled" : "outlined"} onClick={() => setSoloPendientes((v) => !v)} />
            <Box sx={{ flex: 1 }} />
            {agenda && (
              <>
                <Tooltip title="Las citas que siguen sin auditar quedan Auditada · Confirmada · Bien agendada. Revise y luego guarde.">
                  <Button size="small" variant="outlined" color="success" onClick={confirmarSinNovedad}>Confirmar las sin auditar</Button>
                </Tooltip>
                <Button size="small" variant="contained" startIcon={<SaveIcon />} disabled={!pendientesDeGuardar.length}
                  onClick={guardarTodo}>
                  Guardar cambios ({pendientesDeGuardar.length})
                </Button>
              </>
            )}
          </Box>

          {agenda && (
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", mb: 2 }}>
              <Chip label={`${resumen.activas} citas (${resumen.canceladas} canceladas en Zeus)`} />
              <Chip label={`${resumen.auditadas} auditadas`} sx={{ color: SEG.AUDITADA.color }} variant="outlined" />
              <Chip label={`${resumen.en_gestion} en gestión`} sx={{ color: "#B28704" }} variant="outlined" />
              <Chip label={`${resumen.sin_auditar} sin auditar`} sx={{ color: SEG.SIN_AUDITAR.color }} variant="outlined" />
              <Chip label={`${resumen.reprogramadas} reprogramadas`} sx={{ color: RES.REPROGRAMADA.color }} variant="outlined" />
              <Chip label={`${resumen.canceladas_aud} canceladas en auditoría`} sx={{ color: RES.CANCELADA.color }} variant="outlined" />
              <Chip label={`Cobertura ${pct(resumen.activas ? resumen.auditadas / resumen.activas : null)}`}
                sx={{ color: AZUL, fontWeight: 700 }} variant="outlined" />
            </Box>
          )}

          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {codMedico === "" && !error && (
            <Alert severity="info">Escoja el día y el médico para ver su agenda.</Alert>
          )}
          {cargando ? <Box sx={{ textAlign: "center", py: 6 }}><CircularProgress /></Box> : agenda && (
            <TableContainer sx={{ maxHeight: 680 }}>
              <Table size="small" stickyHeader
                sx={{ "& td": { py: 0.5, px: 1, fontSize: 13, verticalAlign: "middle" }, "& th": { py: 0.75, px: 1, fontSize: 13 } }}>
                <TableHead sx={headSx}>
                  <TableRow>
                    <TableCell>Hora</TableCell><TableCell>Paciente</TableCell><TableCell>Entidad</TableCell>
                    <TableCell>Servicio</TableCell>
                    <TableCell sx={{ width: 125 }}>Seguimiento</TableCell><TableCell sx={{ width: 150 }}>Resultado</TableCell>
                    <TableCell sx={{ width: 210 }}>Motivo</TableCell>
                    <TableCell sx={{ minWidth: 180 }}>Observación</TableCell><TableCell sx={{ width: 44 }} />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {citasVisibles.map((c) => {
                    const b = borradores[c.cita_id] || borradorDe(c);
                    const sucio = !igual(b, borradorDe(c));
                    const auditada = c.auditoria?.seguimiento === "AUDITADA";
                    const err = sucio ? validar(b, catalogo) : null;
                    const motivos = (b.resultado && catalogo?.motivos[b.resultado]) || [];
                    const pideObs = b.motivo === "OTRO" || b.resultado === "PENDIENTE";
                    const detalleServicio = [
                      ...c.cups.map((p) => `${p.cups} ${p.nombre}`),
                      c.observacion_cita ? `Observación en Zeus: ${c.observacion_cita}` : "",
                    ].filter(Boolean).join("\n");
                    return (
                      <TableRow key={c.cita_id} hover
                        sx={{ bgcolor: sucio ? "#FFF8E1" : auditada ? "#F1F8E9" : c.auditoria?.seguimiento === "EN_GESTION" ? "#FFFDE7" : undefined, opacity: c.estado_cita === "cancelada" ? 0.6 : 1 }}>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>
                          <Typography sx={{ fontWeight: 700, fontSize: 13 }}>{c.hora}</Typography>
                          <Typography variant="caption" sx={{ color: ESTADO[c.estado_cita].color, fontWeight: 700 }}>
                            {ESTADO[c.estado_cita].label}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 230 }}>
                          <Typography noWrap sx={{ fontWeight: 600, fontSize: 13 }} title={c.paciente}>{c.paciente || "—"}</Typography>
                          <Typography variant="caption" color="text.secondary" noWrap display="block">
                            {c.tipo_id} {c.documento}{c.telefono ? ` · ${c.telefono}` : ""}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 190 }}>
                          <Tooltip title={c.contrato}>
                            <Typography noWrap sx={{ fontSize: 13 }}>{c.entidad}</Typography>
                          </Tooltip>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 280 }}>
                          <Tooltip title={<span style={{ whiteSpace: "pre-line" }}>{detalleServicio || c.servicio}</span>}>
                            <Box>
                              <Typography noWrap sx={{ fontSize: 13 }}>{c.servicio}</Typography>
                              <Typography variant="caption" color="text.secondary" noWrap display="block">
                                {c.cups.map((p) => p.cups).join(", ")}
                                {c.observacion_cita && <span style={{ color: "#6A1B9A" }}>{c.cups.length ? " · " : ""}Zeus: {c.observacion_cita}</span>}
                              </Typography>
                            </Box>
                          </Tooltip>
                        </TableCell>
                        <TableCell>
                          <Select size="small" fullWidth value={b.seguimiento}
                            onChange={(e) => cambiar(c.cita_id, { seguimiento: e.target.value as SegCita })}
                            sx={{ ...SEL_SX, color: SEG[b.seguimiento].color, fontWeight: 700 }}>
                            {(catalogo?.seguimientos || []).map(([k, t]) => (
                              <MenuItem key={k} value={k} dense><Punto color={SEG[k].color} />{t}</MenuItem>
                            ))}
                          </Select>
                        </TableCell>
                        <TableCell>
                          <Select size="small" fullWidth displayEmpty value={b.resultado}
                            onChange={(e) => cambiar(c.cita_id, { resultado: e.target.value as Resultado })}
                            sx={{ ...SEL_SX, color: b.resultado ? RES[b.resultado].color : "#9E9E9E", fontWeight: b.resultado ? 700 : 400 }}
                            error={!!err && err.includes("Confirmada")}>
                            <MenuItem value="" dense>Sin resultado</MenuItem>
                            {(catalogo?.resultados || []).map(([k, t]) => (
                              <MenuItem key={k} value={k} dense><Punto color={RES[k].color} />{t}</MenuItem>
                            ))}
                          </Select>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 210 }}>
                          {motivos.length ? (
                            <Select size="small" fullWidth displayEmpty value={b.motivo}
                              onChange={(e) => cambiar(c.cita_id, { motivo: String(e.target.value) })}
                              error={err === "Escoja el motivo"} sx={{ ...SEL_SX, color: b.motivo ? undefined : "#9E9E9E" }}
                              renderValue={(v) => {
                                const t = motivos.find(([k]) => k === v)?.[1];
                                return t ? <Tooltip title={t}><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{t}</span></Tooltip> : "Escoja el motivo";
                              }}>
                              {motivos.map(([k, t]) => <MenuItem key={k} value={k} dense>{t}</MenuItem>)}
                            </Select>
                          ) : (
                            <Typography variant="caption" color="text.secondary">
                              {b.resultado === "PENDIENTE" ? "Describa en la observación qué falta" : "—"}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <TextField size="small" fullWidth multiline maxRows={3} value={b.observacion}
                            placeholder={pideObs ? "Obligatoria" : "Observación (opcional)"}
                            error={pideObs && !b.observacion.trim()}
                            InputProps={{ sx: { fontSize: 13, py: 0.6 } }}
                            onChange={(e) => cambiar(c.cita_id, { observacion: e.target.value })} />
                          {c.auditoria?.fecha && (
                            <Typography variant="caption" color="text.secondary" noWrap display="block" sx={{ fontSize: 11 }}>
                              {c.auditoria.usuario} · {fecha(c.auditoria.fecha)}
                              {c.auditoria.usuario_creo && c.auditoria.usuario_creo !== c.auditoria.usuario
                                ? ` (auditó: ${c.auditoria.usuario_creo})` : ""}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Tooltip title={err || (sucio ? "Guardar esta cita" : "Sin cambios")}>
                            <span>
                              <IconButton size="small" color="primary" disabled={!sucio || !!err || guardando[c.cita_id]}
                                onClick={async () => { if (await guardar(c)) { setAviso({ tipo: "success", texto: "Guardado" }); cargarMedicos(); } }}>
                                {guardando[c.cita_id] ? <CircularProgress size={16} /> : <SaveIcon fontSize="small" />}
                              </IconButton>
                            </span>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!citasVisibles.length && (
                    <TableRow><TableCell colSpan={9} align="center">Sin citas para el filtro</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>
      )}

      {/* ── Indicadores ── */}
      {tab === 1 && (
        <Box>
          <Paper sx={{ ...cardSx, mb: 2 }}>
            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center" }}>
              <TextField label="Desde" type="date" size="small" value={desde}
                onChange={(e) => e.target.value && setDesde(e.target.value)} InputLabelProps={{ shrink: true }} />
              <TextField label="Hasta" type="date" size="small" value={hasta}
                onChange={(e) => e.target.value && setHasta(e.target.value)} InputLabelProps={{ shrink: true }} />
              <FormControl size="small" sx={{ minWidth: 300 }}>
                <InputLabel>Médico</InputLabel>
                <Select label="Médico" value={indMedico} onChange={(e) => setIndMedico(e.target.value as number | "")}>
                  <MenuItem value="">Todos</MenuItem>
                  {(ind?.por_medico || []).map((m) => <MenuItem key={m.cod_medico} value={m.cod_medico}>{m.medico}</MenuItem>)}
                </Select>
              </FormControl>
              <FormControl size="small" sx={{ minWidth: 220 }}>
                <InputLabel>Auditor</InputLabel>
                <Select label="Auditor" value={indUsuario} onChange={(e) => setIndUsuario(String(e.target.value))}>
                  <MenuItem value="">Todos</MenuItem>
                  {(ind?.usuarios || []).map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
                </Select>
              </FormControl>
              {cargandoInd && <CircularProgress size={22} />}
            </Box>
          </Paper>
          {errInd && <Alert severity="error" sx={{ mb: 2 }}>{errInd}</Alert>}
          {ind && (
            <>
              <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} sm={6} md={3}>
                  <Kpi titulo="Cobertura de auditoría" valor={pct(ind.resumen.cobertura)} color={AZUL}
                    detalle={`${ind.resumen.auditadas} auditadas de ${ind.resumen.citas} citas · ${ind.resumen.sin_auditar} sin auditar`} />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <Kpi titulo="Agendas auditadas completas" valor={`${ind.resumen.agendas_completas} / ${ind.resumen.agendas}`} color="#2E7D32"
                    detalle={`${ind.resumen.agendas_parciales} parciales · ${ind.resumen.agendas_sin_auditar} sin auditar`} />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <Kpi titulo="Reprogramadas + canceladas" valor={ind.resumen.reprogramada + ind.resumen.cancelada} color={RES.REPROGRAMADA.color}
                    detalle={`${pct(ind.resumen.tasa_novedad)} de las auditadas · ${ind.resumen.reprogramada} reprog. · ${ind.resumen.cancelada} canc.`} />
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <Kpi titulo="En gestión (pendientes)" valor={ind.resumen.en_gestion} color={RES.PENDIENTE.color}
                    detalle={`${ind.resumen.auditores} auditor(es) · ${fecha(ind.desde)} a ${fecha(ind.hasta)}`} />
                </Grid>
              </Grid>

              <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} md={8}>
                  <Paper sx={cardSx}>
                    <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>Citas y resultado de la auditoría por día</Typography>
                    {ind.por_dia.length ? (
                      <BarChart height={300}
                        xAxis={[{ scaleType: "band", data: ind.por_dia.map((d) => fecha(d.fecha).slice(0, 5)) }]}
                        series={[
                          { data: ind.por_dia.map((d) => d.citas), label: "Citas", color: "#B0BEC5" },
                          { data: ind.por_dia.map((d) => d.confirmadas), label: "Confirmadas", color: RES.CONFIRMADA.color, stack: "aud" },
                          { data: ind.por_dia.map((d) => d.reprogramadas), label: "Reprogramadas", color: RES.REPROGRAMADA.color, stack: "aud" },
                          { data: ind.por_dia.map((d) => d.canceladas), label: "Canceladas", color: RES.CANCELADA.color, stack: "aud" },
                          { data: ind.por_dia.map((d) => d.en_gestion), label: "En gestión", color: RES.PENDIENTE.color, stack: "aud" },
                        ]}
                        margin={{ top: 40, bottom: 30, left: 50, right: 10 }}
                        slotProps={{ legend: { position: { vertical: "top", horizontal: "middle" }, itemMarkWidth: 10, itemMarkHeight: 10, labelStyle: { fontSize: 12 } } }} />
                    ) : <Typography variant="body2" color="text.secondary">Sin citas en el rango.</Typography>}
                  </Paper>
                </Grid>
                <Grid item xs={12} md={4}>
                  <Paper sx={{ ...cardSx, height: "100%" }}>
                    <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>Resultado</Typography>
                    {ind.resultados.some((r) => r.cantidad) ? (
                      <PieChart height={170}
                        series={[{
                          data: ind.resultados.filter((r) => r.cantidad).map((r) => ({ id: r.resultado, value: r.cantidad, label: r.label, color: RES[r.resultado].color })),
                          innerRadius: 45, outerRadius: 75, paddingAngle: 2, cornerRadius: 3, cx: 80,
                        }]}
                        slotProps={{ legend: { hidden: true } }} />
                    ) : <Typography variant="body2" color="text.secondary" sx={{ py: 3 }}>Aún no hay citas auditadas en el rango.</Typography>}
                    <Table size="small">
                      <TableBody>
                        {ind.resultados.map((r) => (
                          <TableRow key={r.resultado}>
                            <TableCell sx={{ display: "flex", alignItems: "center" }}><Punto color={RES[r.resultado].color} />{r.label}</TableCell>
                            <TableCell align="right">{r.cantidad}</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 700 }}>{pct(r.pct)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Paper>
                </Grid>
              </Grid>

              <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} md={5}>
                  <Paper sx={{ ...cardSx, height: "100%" }}>
                    <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>Motivos</Typography>
                    <TableContainer sx={{ maxHeight: 420 }}>
                      <Table size="small" stickyHeader>
                        <TableHead sx={headSx}>
                          <TableRow>
                            <TableCell>Motivo</TableCell><TableCell align="right">Citas</TableCell>
                            <TableCell align="right">% del resultado</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {ind.motivos.map((m) => (
                            <TableRow key={`${m.resultado}-${m.motivo}`} hover>
                              <TableCell>
                                <Box sx={{ display: "flex", alignItems: "center" }}><Punto color={RES[m.resultado].color} />{m.label}</Box>
                                <Typography variant="caption" color="text.secondary" sx={{ pl: 2 }}>{RES[m.resultado].label}</Typography>
                              </TableCell>
                              <TableCell align="right" sx={{ fontWeight: 700 }}>{m.cantidad}</TableCell>
                              <TableCell align="right">{pct(m.pct)}</TableCell>
                            </TableRow>
                          ))}
                          {!ind.motivos.length && (
                            <TableRow><TableCell colSpan={3} align="center">Sin motivos registrados</TableCell></TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Paper>
                </Grid>
                <Grid item xs={12} md={7}>
                  <Paper sx={{ ...cardSx, height: "100%" }}>
                    <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>Por auditor</Typography>
                    <Table size="small">
                      <TableHead sx={headSx}>
                        <TableRow>
                          <TableCell>Usuario</TableCell><TableCell align="right">Días</TableCell>
                          <TableCell align="right">Agendas</TableCell><TableCell align="right">Auditadas</TableCell>
                          <TableCell align="right">En gestión</TableCell><TableCell align="right">Reprog.</TableCell>
                          <TableCell align="right">Canc.</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {ind.por_usuario.map((u) => (
                          <TableRow key={u.usuario}>
                            <TableCell sx={{ fontWeight: 600 }}>{u.usuario}</TableCell>
                            <TableCell align="right">{u.dias_con_auditoria}</TableCell>
                            <TableCell align="right">{u.agendas}</TableCell>
                            <TableCell align="right" sx={{ color: SEG.AUDITADA.color, fontWeight: 700 }}>{u.auditadas}</TableCell>
                            <TableCell align="right">{u.en_gestion}</TableCell>
                            <TableCell align="right">{u.reprogramadas}</TableCell>
                            <TableCell align="right">{u.canceladas}</TableCell>
                          </TableRow>
                        ))}
                        {!ind.por_usuario.length && (
                          <TableRow><TableCell colSpan={7} align="center">Nadie ha auditado en el rango</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </Paper>
                </Grid>
              </Grid>

              <Paper sx={{ ...cardSx, mb: 2 }}>
                <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>Por médico</Typography>
                <TableContainer sx={{ maxHeight: 420 }}>
                  <Table size="small" stickyHeader>
                    <TableHead sx={headSx}>
                      <TableRow>
                        <TableCell>Médico</TableCell><TableCell align="right">Agendas</TableCell>
                        <TableCell align="right">Completas</TableCell><TableCell align="right">Citas</TableCell>
                        <TableCell align="right">Auditadas</TableCell><TableCell align="right">En gestión</TableCell>
                        <TableCell align="right">Confirmadas</TableCell><TableCell align="right">Reprogramadas</TableCell>
                        <TableCell align="right">Canceladas</TableCell><TableCell align="right">Cobertura</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {ind.por_medico.map((m) => (
                        <TableRow key={m.cod_medico} hover>
                          <TableCell sx={{ fontWeight: 600 }}>{m.medico}</TableCell>
                          <TableCell align="right">{m.agendas}</TableCell>
                          <TableCell align="right">{m.agendas_completas}</TableCell>
                          <TableCell align="right">{m.citas}</TableCell>
                          <TableCell align="right" sx={{ color: SEG.AUDITADA.color, fontWeight: 700 }}>{m.auditadas}</TableCell>
                          <TableCell align="right">{m.en_gestion}</TableCell>
                          <TableCell align="right">{m.confirmadas}</TableCell>
                          <TableCell align="right" sx={{ color: m.reprogramadas ? RES.REPROGRAMADA.color : undefined, fontWeight: 700 }}>{m.reprogramadas}</TableCell>
                          <TableCell align="right" sx={{ color: m.canceladas ? RES.CANCELADA.color : undefined, fontWeight: 700 }}>{m.canceladas}</TableCell>
                          <TableCell align="right">{pct(m.cobertura)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Paper>

              <Paper sx={cardSx}>
                <Typography sx={{ fontWeight: 700, color: AZUL, mb: 1 }}>
                  Citas reprogramadas, canceladas y pendientes de gestión ({ind.novedades.length})
                </Typography>
                <TableContainer sx={{ maxHeight: 460 }}>
                  <Table size="small" stickyHeader>
                    <TableHead sx={headSx}>
                      <TableRow>
                        <TableCell>Fecha cita</TableCell><TableCell>Médico</TableCell><TableCell>Paciente</TableCell>
                        <TableCell>Entidad</TableCell><TableCell>Servicio</TableCell><TableCell>Resultado</TableCell>
                        <TableCell>Motivo / observación</TableCell><TableCell>Auditor</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {ind.novedades.map((h) => (
                        <TableRow key={h.cita_id} hover>
                          <TableCell sx={{ whiteSpace: "nowrap" }}>{fecha(h.fecha_cita)}</TableCell>
                          <TableCell>{h.medico}</TableCell>
                          <TableCell>{h.paciente}<Typography variant="caption" display="block" color="text.secondary">{h.documento}</Typography></TableCell>
                          <TableCell>{h.entidad}</TableCell>
                          <TableCell>{h.servicio}</TableCell>
                          <TableCell sx={{ whiteSpace: "nowrap", color: RES[h.resultado].color, fontWeight: 700 }}>
                            <Box sx={{ display: "flex", alignItems: "center" }}><Punto color={RES[h.resultado].color} />{RES[h.resultado].label}</Box>
                          </TableCell>
                          <TableCell sx={{ maxWidth: 320 }}>
                            {h.motivo && <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{h.motivo}</Typography>}
                            {h.observacion && <Typography variant="caption" color="text.secondary">{h.observacion}</Typography>}
                          </TableCell>
                          <TableCell>{h.usuario}<Typography variant="caption" display="block" color="text.secondary">{fecha(h.fecha)}</Typography></TableCell>
                        </TableRow>
                      ))}
                      {!ind.novedades.length && (
                        <TableRow><TableCell colSpan={8} align="center">Sin citas reprogramadas, canceladas ni pendientes en el rango</TableCell></TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Paper>
            </>
          )}
        </Box>
      )}

      {aviso && (
        <Snackbar open autoHideDuration={4000} onClose={() => setAviso(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}>
          <Alert severity={aviso.tipo} onClose={() => setAviso(null)}>{aviso.texto}</Alert>
        </Snackbar>
      )}
    </Box>
  );
};

export default AuditoriaCitas;
