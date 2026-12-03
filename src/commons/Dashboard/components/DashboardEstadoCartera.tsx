import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Button, Chip, CircularProgress, FormControl, Grid, MenuItem, Paper, Select,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import Chart from "react-apexcharts";
import { ApexOptions } from "apexcharts";
import CONFIG from "../../../config/api.js";

// ── Tipos ──────────────────────────────────────────────────────────────────
type RangoKey = "d0_30" | "d31_60" | "d61_90" | "d91_180" | "d181_360" | "d360";

interface Entidad {
  nit: string;
  entidad: string;
  tipo: string;
  d0_30: number; d31_60: number; d61_90: number; d91_180: number; d181_360: number; d360: number;
  cartera: number;
  mayor90: number;
  glosas: number;
}
interface Tendencia { mes: string; nit: string; entidad: string; tipo: string; cartera: number; glosas: number; }
interface Datos {
  corte: string;
  periodo: string;
  ultimo_periodo: string;
  sin_datos: boolean;
  entidades: Entidad[];
  tendencia: Tendencia[];
}

// ── Constantes ─────────────────────────────────────────────────────────────
const RANGOS: { k: RangoKey; label: string; color: string }[] = [
  { k: "d0_30",    label: "0-30",    color: "#5B9BD5" },
  { k: "d31_60",   label: "31-60",   color: "#2E75B6" },
  { k: "d61_90",   label: "61-90",   color: "#1F4E79" },
  { k: "d91_180",  label: "91-180",  color: "#F4B183" },
  { k: "d181_360", label: "181-360", color: "#C55A11" },
  { k: "d360",     label: "360+",    color: "#843C0C" },
];
const TIPOS = ["Aseguradoras / SOAT", "EPS / Reg. especiales", "IPS / Otros", "Medicina prepagada"];
const AZUL = "#1F4E79";
const NARANJA = "#C55A11";
const VERDE = "#375623";
const MESES = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
const NOMBRE_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
  "septiembre", "octubre", "noviembre", "diciembre"];
const TOP_DETALLE = 40;

// ── Formato ────────────────────────────────────────────────────────────────
const millones = (v: number, dec = 0) =>
  (v / 1e6).toLocaleString("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const mM = (v: number) => (v < 0 ? `$−${millones(-v)} M` : `$${millones(v)} M`);
const pct = (v: number) => `${(v * 100).toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const corteLargo = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} de ${NOMBRE_MES[m - 1]} de ${y}`;
};
/** Color de fondo con intensidad proporcional al peso de la celda en su columna. */
const calor = (hex: string, ratio: number) => {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const a = ratio <= 0 ? 0 : 0.08 + 0.62 * Math.min(1, ratio);
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
};

const cardSx = { p: 3, borderRadius: 4, overflow: "hidden", boxShadow: "0 2px 10px rgba(31,78,121,0.08)", height: "100%" };

// ── Componentes pequeños ───────────────────────────────────────────────────
const Kpi: React.FC<{ titulo: string; valor: string; detalle: string; color: string }> = ({ titulo, valor, detalle, color }) => (
  <Paper sx={{ ...cardSx, borderBottom: `5px solid ${color}33` }}>
    <Typography variant="body2" color="text.secondary">{titulo}</Typography>
    <Typography sx={{ fontSize: 34, fontWeight: 800, color, lineHeight: 1.3, my: 0.5 }}>{valor}</Typography>
    <Typography variant="body2" color="text.secondary">{detalle}</Typography>
  </Paper>
);

const TituloTarjeta: React.FC<{ titulo: string; sub?: string }> = ({ titulo, sub }) => (
  <Box sx={{ mb: 1 }}>
    <Typography sx={{ fontWeight: 700, color: AZUL, fontSize: 17 }}>{titulo}</Typography>
    {sub && <Typography variant="body2" color="text.secondary">{sub}</Typography>}
  </Box>
);

// ── Pantalla ───────────────────────────────────────────────────────────────
const DashboardEstadoCartera: React.FC = () => {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [corte, setCorte] = useState(hoyISO());
  const [tipo, setTipo] = useState("");
  const [nit, setNit] = useState("");
  const [rangos, setRangos] = useState<RangoKey[]>([]);

  const cargar = useCallback(async (c: string) => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetch(`${CONFIG.API_ENDPOINT}/dashboard/estado-cartera/?corte=${c}`, {
        headers: { Authorization: `Token ${localStorage.getItem("token") || ""}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error al cargar la cartera");
      setDatos(json);
    } catch (e: any) {
      setError(e.message || "Error de conexión");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(corte); }, [corte, cargar]);

  const limpiar = () => { setTipo(""); setNit(""); setRangos([]); };
  const toggleRango = (k: RangoKey) =>
    setRangos((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  const rangosActivos = rangos.length ? RANGOS.filter((r) => rangos.includes(r.k)) : RANGOS;
  const rangoActivo = (k: RangoKey) => !rangos.length || rangos.includes(k);

  // Entidades según tipo y entidad elegidos
  const entidadesTipo = useMemo(
    () => (datos?.entidades || []).filter((e) => !tipo || e.tipo === tipo),
    [datos, tipo]
  );
  const fil = useMemo(() => entidadesTipo.filter((e) => !nit || e.nit === nit), [entidadesTipo, nit]);

  // Si la entidad elegida no es del tipo elegido, se suelta
  useEffect(() => {
    if (nit && datos && !entidadesTipo.some((e) => e.nit === nit)) setNit("");
  }, [entidadesTipo, nit, datos]);

  const ind = useMemo(() => {
    const s = (k: keyof Entidad) => fil.reduce((a, r) => a + (r[k] as number), 0);
    const cartera = s("cartera"), mayor90 = s("mayor90"), glosas = s("glosas");
    return { cartera, mayor90, glosas, neto: cartera - glosas, neto90: mayor90 - glosas, pct90: cartera ? mayor90 / cartera : 0 };
  }, [fil]);

  const porRango = useMemo(
    () => RANGOS.map((r) => ({ ...r, valor: fil.reduce((a, e) => a + e[r.k], 0) })),
    [fil]
  );

  const evolucion = useMemo(() => {
    if (!datos) return [];
    const anio = datos.periodo.slice(0, 4);
    const m = new Map<string, number>();
    datos.tendencia
      .filter((t) => (!tipo || t.tipo === tipo) && (!nit || t.nit === nit))
      .forEach((t) => m.set(t.mes, (m.get(t.mes) || 0) + t.cartera));
    const hasta = Number(datos.periodo.slice(4, 6));
    return MESES.slice(0, hasta).map((mm) => ({ mes: mm, cartera: m.get(`${anio}-${mm}`) || 0 }));
  }, [datos, tipo, nit]);

  // Orden por el saldo de los rangos elegidos
  const saldoRangos = useCallback(
    (e: Entidad) => rangosActivos.reduce((a, r) => a + e[r.k], 0),
    [rangosActivos]
  );
  const ordenadas = useMemo(
    () => [...fil].filter((e) => saldoRangos(e) > 0).sort((a, b) => saldoRangos(b) - saldoRangos(a)),
    [fil, saldoRangos]
  );
  const top10 = ordenadas.slice(0, 10);

  const detalle = useMemo(() => {
    const base = [...fil].sort((a, b) => b.cartera - a.cartera);
    const top = base.slice(0, TOP_DETALLE);
    const resto = base.slice(TOP_DETALLE);
    const suma = (rows: Entidad[], k: keyof Entidad) => rows.reduce((a, r) => a + (r[k] as number), 0);
    const fila = (rows: Entidad[], nombre: string) => ({
      nit: "", entidad: nombre, tipo: "",
      ...Object.fromEntries(RANGOS.map((r) => [r.k, suma(rows, r.k)])),
      cartera: suma(rows, "cartera"), mayor90: suma(rows, "mayor90"), glosas: suma(rows, "glosas"),
    }) as Entidad;
    const max = Object.fromEntries(
      [...RANGOS.map((r) => r.k), "cartera", "mayor90"].map((k) => [k, Math.max(0, ...top.map((r) => r[k as keyof Entidad] as number))])
    ) as Record<string, number>;
    return { top, resto: resto.length ? fila(resto, `Resto (${resto.length} entidades)`) : null, total: fila(base, "Total"), max };
  }, [fil]);

  const conGlosas = useMemo(
    () => fil.filter((e) => e.glosas > 0)
      .map((e) => ({ ...e, neto: e.cartera - e.glosas, pctGlosa: e.cartera ? e.glosas / e.cartera : 0 }))
      .sort((a, b) => b.glosas - a.glosas),
    [fil]
  );

  // ── Gráficas ─────────────────────────────────────────────────────────────
  const opcRangos: ApexOptions = {
    chart: {
      type: "bar", toolbar: { show: false }, fontFamily: "inherit",
      events: { dataPointSelection: (_e, _c, cfg) => toggleRango(RANGOS[cfg.dataPointIndex].k) },
    },
    plotOptions: { bar: { distributed: true, borderRadius: 10, columnWidth: "78%", dataLabels: { position: "top" } } },
    colors: RANGOS.map((r) => r.color),
    fill: { opacity: RANGOS.map((r) => (rangoActivo(r.k) ? 1 : 0.25)) as any },
    dataLabels: { enabled: true, offsetY: -22, style: { colors: ["#333"], fontWeight: 500 }, formatter: (v: number) => millones(v) },
    legend: { show: false },
    xaxis: { categories: RANGOS.map((r) => r.label), axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { show: false },
    grid: { show: false },
    annotations: {
      xaxis: [{ x: "91-180", offsetX: -48, borderColor: "#888", strokeDashArray: 4,
        label: { text: "90 días", orientation: "horizontal", borderWidth: 0, style: { background: "transparent", color: "#555" } } }],
    },
    tooltip: { y: { formatter: (v: number) => mM(v) } },
    states: { active: { filter: { type: "none" } } },
  };

  const ultimo = evolucion.length - 1;
  const opcEvolucion: ApexOptions = {
    chart: { type: "area", toolbar: { show: false }, zoom: { enabled: false }, fontFamily: "inherit" },
    colors: [AZUL],
    stroke: { width: 2.5, curve: "straight" },
    fill: { type: "solid", opacity: 0.08 },
    markers: {
      size: 5, strokeWidth: 0,
      discrete: ultimo >= 0 ? [{ seriesIndex: 0, dataPointIndex: ultimo, fillColor: NARANJA, strokeColor: NARANJA, size: 7 }] : [],
    },
    dataLabels: { enabled: false },
    xaxis: { categories: evolucion.map((e) => e.mes), axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { min: 0, labels: { formatter: (v: number) => millones(v) } },
    grid: { borderColor: "#eee" },
    annotations: ultimo >= 0 ? {
      points: [{ x: evolucion[ultimo].mes, y: evolucion[ultimo].cartera, marker: { size: 0 },
        label: { text: mM(evolucion[ultimo].cartera), borderWidth: 0, offsetY: -6, style: { background: "transparent", fontSize: "13px" } } }],
    } : {},
    tooltip: { y: { formatter: (v: number) => mM(v) } },
  };

  const opcEntidades: ApexOptions = {
    chart: {
      type: "bar", stacked: true, toolbar: { show: false }, fontFamily: "inherit",
      events: { dataPointSelection: (_e, _c, cfg) => {
        const e = top10[cfg.dataPointIndex];
        if (e) setNit((prev) => (prev === e.nit ? "" : e.nit));
      } },
    },
    plotOptions: { bar: { horizontal: true, borderRadius: 6, barHeight: "70%",
      dataLabels: { total: { enabled: true, offsetX: 8, formatter: (v?: string) => mM(Number(v || 0)), style: { fontWeight: 500 } } } } },
    colors: rangosActivos.map((r) => r.color),
    stroke: { width: 2, colors: ["#fff"] },
    dataLabels: { enabled: false },
    legend: { show: false },
    // Margen a la derecha para que la etiqueta del total no se corte
    xaxis: { categories: top10.map((e) => e.entidad), min: 0, max: Math.max(1, ...top10.map(saldoRangos)) * 1.15,
      labels: { show: false }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: { maxWidth: 230, style: { fontSize: "13px" } } },
    grid: { show: false },
    tooltip: { y: { formatter: (v: number) => mM(v) } },
  };

  const opcGlosas: ApexOptions = {
    chart: { type: "bar", toolbar: { show: false }, fontFamily: "inherit" },
    plotOptions: { bar: { horizontal: true, borderRadius: 6, barHeight: "75%" } },
    colors: ["#9DC3E6", AZUL],
    dataLabels: { enabled: false },
    legend: { position: "top", horizontalAlign: "left" },
    // Límites fijos: con una sola entidad ApexCharts calcula mal la escala y la barra se sale de la tarjeta
    xaxis: {
      categories: conGlosas.map((e) => e.entidad),
      min: Math.min(0, ...conGlosas.map((e) => e.neto)) * 1.1,
      max: Math.max(1, ...conGlosas.map((e) => e.cartera)) * 1.1,
      tickAmount: 4,
      labels: { formatter: (v: string) => millones(Number(v)) },
    },
    yaxis: { labels: { maxWidth: 200 } },
    grid: { borderColor: "#eee" },
    tooltip: { y: { formatter: (v: number) => mM(v) } },
  };

  // ── Render ───────────────────────────────────────────────────────────────
  const celdaMonto = (v: number, color: string, ratio: number, activo = true) => (
    <TableCell align="right" sx={{ bgcolor: activo ? calor(color, ratio) : "transparent", opacity: activo ? 1 : 0.35 }}>
      {v ? millones(v, 1) : "-"}
    </TableCell>
  );

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, bgcolor: "#EEF4FA", minHeight: "100vh" }}>
      {/* Encabezado */}
      <Paper sx={{ px: 4, py: 3, mb: 3, borderRadius: 5, bgcolor: AZUL, color: "#fff",
        display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 2 }}>
        <Box>
          <Typography sx={{ fontSize: 30, fontWeight: 800 }}>Estado de cartera</Typography>
          <Typography sx={{ opacity: 0.9 }}>
            Corte {corteLargo(corte)} · Contabilidad_Neuro · cifras en millones de pesos (M)
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 2, alignItems: "center" }}>
          <TextField
            type="date" size="small" label="Fecha de corte" value={corte}
            onChange={(e) => e.target.value && setCorte(e.target.value)}
            InputLabelProps={{ shrink: true, sx: { color: "#fff !important" } }}
            inputProps={{ max: hoyISO() }}
            sx={{ bgcolor: "rgba(255,255,255,0.12)", borderRadius: 2, input: { color: "#fff", colorScheme: "dark" } }}
          />
          <Button onClick={limpiar} sx={{ bgcolor: "rgba(255,255,255,0.15)", color: "#fff", borderRadius: 6, px: 3,
            fontWeight: 700, textTransform: "none", "&:hover": { bgcolor: "rgba(255,255,255,0.25)" } }}>
            Limpiar filtros
          </Button>
        </Box>
      </Paper>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {datos && datos.sin_datos && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          No hay saldos del período {datos.periodo} en Contabilidad_Neuro (último período cargado: {datos.ultimo_periodo || "—"}).
        </Alert>
      )}
      {cargando && !datos && <Box sx={{ textAlign: "center", py: 8 }}><CircularProgress /></Box>}

      {datos && (
        <Grid container spacing={3} sx={{ opacity: cargando ? 0.5 : 1 }}>
          {/* Filtros */}
          <Grid item xs={12} md={3} lg={2.4}>
            <Paper sx={{ ...cardSx, position: { md: "sticky" }, top: 16, height: "auto" }}>
              <Typography sx={{ fontWeight: 700, color: AZUL, fontSize: 18, mb: 2 }}>Filtros</Typography>

              <Typography variant="body2" sx={{ fontWeight: 600, color: "text.secondary", mb: 1 }}>Tipo de entidad</Typography>
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 3 }}>
                {["", ...TIPOS].map((t) => (
                  <Chip key={t || "todos"} label={t || "Todos"} onClick={() => setTipo(t)}
                    variant={tipo === t ? "filled" : "outlined"}
                    sx={{ borderRadius: 5, py: 2.2, fontSize: 14, ...(tipo === t ? { bgcolor: AZUL, color: "#fff" } : {}) }} />
                ))}
              </Box>

              <Typography variant="body2" sx={{ fontWeight: 600, color: "text.secondary", mb: 1 }}>Entidad</Typography>
              <FormControl fullWidth size="small" sx={{ mb: 3 }}>
                <Select value={nit} displayEmpty onChange={(e) => setNit(e.target.value)} sx={{ borderRadius: 4 }}>
                  <MenuItem value="">Todas las entidades</MenuItem>
                  {[...entidadesTipo].sort((a, b) => a.entidad.localeCompare(b.entidad)).map((e) => (
                    <MenuItem key={e.nit} value={e.nit}>{e.entidad}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              <Typography variant="body2" sx={{ fontWeight: 600, color: "text.secondary", mb: 1 }}>Días vencidos</Typography>
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                {RANGOS.map((r) => (
                  <Chip key={r.k} label={r.label} onClick={() => toggleRango(r.k)}
                    icon={<Box component="span" sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: r.color, ml: "10px !important" }} />}
                    variant={rangos.includes(r.k) ? "filled" : "outlined"}
                    sx={{ borderRadius: 5, py: 2.2, fontSize: 14, ...(rangos.includes(r.k) ? { bgcolor: "#DCE8F4" } : {}) }} />
                ))}
              </Box>
            </Paper>
          </Grid>

          {/* Contenido */}
          <Grid item xs={12} md={9} lg={9.6}>
            <Typography sx={{ fontSize: 17, mb: 2 }}>
              La cartera suma {mM(ind.cartera)}; {pct(ind.pct90)} ({mM(ind.mayor90)}) lleva más de 90 días vencida
              {ind.glosas > 0
                ? ` y las glosas aceptadas descuentan ${mM(ind.glosas)}, para un saldo neto de ${mM(ind.neto)}.`
                : "."}
            </Typography>

            <Grid container spacing={3} sx={{ mb: 3 }}>
              <Grid item xs={12} sm={6} xl={3}>
                <Kpi titulo="Cartera total" valor={mM(ind.cartera)} detalle="Cuenta 1302, facturas con saldo positivo" color={AZUL} />
              </Grid>
              <Grid item xs={12} sm={6} xl={3}>
                <Kpi titulo="Vencida a más de 90 días" valor={mM(ind.mayor90)} detalle={`${pct(ind.pct90)} de la cartera total`} color={NARANJA} />
              </Grid>
              <Grid item xs={12} sm={6} xl={3}>
                <Kpi titulo="Glosas cargadas (aceptadas)" valor={mM(ind.glosas)}
                  detalle={`${pct(ind.cartera ? ind.glosas / ind.cartera : 0)} de la cartera`} color="#2E75B6" />
              </Grid>
              <Grid item xs={12} sm={6} xl={3}>
                <Kpi titulo="Saldo cartera − glosas" valor={mM(ind.neto)}
                  detalle={`Vencida >90 días neta de glosas: ${mM(ind.neto90)}`} color={VERDE} />
              </Grid>
            </Grid>

            <Grid container spacing={3} sx={{ mb: 3 }}>
              <Grid item xs={12} lg={6}>
                <Paper sx={cardSx}>
                  <TituloTarjeta titulo="Saldo por días vencidos"
                    sub="Azules: hasta 90 días. Naranjas: más de 90 días. Clic en una barra para resaltar el rango." />
                  <Chart type="bar" height={330} options={opcRangos}
                    series={[{ name: "Saldo", data: porRango.map((r) => r.valor) }]} />
                </Paper>
              </Grid>
              <Grid item xs={12} lg={6}>
                <Paper sx={cardSx}>
                  <TituloTarjeta titulo="Evolución de la cartera total"
                    sub="Cierre de cada mes. Responde a los filtros de tipo de entidad y entidad." />
                  <Chart type="area" height={330} options={opcEvolucion}
                    series={[{ name: "Cartera", data: evolucion.map((e) => e.cartera) }]} />
                </Paper>
              </Grid>
            </Grid>

            <Paper sx={{ ...cardSx, height: "auto", mb: 3 }}>
              <TituloTarjeta titulo="Entidades con mayor saldo"
                sub="Ordenadas por saldo total, con el color de cada rango de días vencidos. Clic en una barra para filtrar por entidad." />
              {top10.length ? (
                <Chart type="bar" height={Math.max(160, top10.length * 38 + 40)} options={opcEntidades}
                  series={rangosActivos.map((r) => ({ name: r.label, data: top10.map((e) => e[r.k]) }))} />
              ) : <Typography color="text.secondary">Sin saldo en los rangos elegidos.</Typography>}
            </Paper>

            <Paper sx={{ ...cardSx, height: "auto", mb: 3 }}>
              <TituloTarjeta titulo={`Detalle por entidad (${TOP_DETALLE} principales + resto)`}
                sub="La intensidad del color indica el peso de cada celda dentro de su columna. Clic en una fila para filtrar por entidad." />
              <TableContainer sx={{ border: "1px solid #e3eaf2", borderRadius: 3 }}>
                <Table size="small" sx={{ "& td, & th": { py: 1.1, fontSize: 14 } }}>
                  <TableHead>
                    <TableRow sx={{ bgcolor: "#EEF4FA", "& th": { fontWeight: 700, color: AZUL } }}>
                      <TableCell>Entidad</TableCell>
                      {RANGOS.map((r) => <TableCell key={r.k} align="right">{r.label}</TableCell>)}
                      <TableCell align="right">Total</TableCell>
                      <TableCell align="right">&gt; 90 días</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {detalle.top.map((e) => (
                      <TableRow key={e.nit} hover onClick={() => setNit((p) => (p === e.nit ? "" : e.nit))}
                        sx={{ cursor: "pointer", bgcolor: nit === e.nit ? "#E3EEF8" : undefined }}>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>{e.entidad}</TableCell>
                        {RANGOS.map((r) => (
                          <React.Fragment key={r.k}>
                            {celdaMonto(e[r.k], r.color, detalle.max[r.k] ? e[r.k] / detalle.max[r.k] : 0, rangoActivo(r.k))}
                          </React.Fragment>
                        ))}
                        <TableCell align="right" sx={{ fontWeight: 700 }}>{millones(e.cartera, 1)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>{e.mayor90 ? millones(e.mayor90, 1) : "-"}</TableCell>
                      </TableRow>
                    ))}
                    {[detalle.resto, detalle.total].filter(Boolean).map((e) => (
                      <TableRow key={e!.entidad} sx={{ bgcolor: "#F6F9FC", "& td": { fontWeight: 700 } }}>
                        <TableCell>{e!.entidad}</TableCell>
                        {RANGOS.map((r) => (
                          <TableCell key={r.k} align="right" sx={{ opacity: rangoActivo(r.k) ? 1 : 0.35 }}>
                            {e![r.k] ? millones(e![r.k], 1) : "-"}
                          </TableCell>
                        ))}
                        <TableCell align="right">{millones(e!.cartera, 1)}</TableCell>
                        <TableCell align="right">{e!.mayor90 ? millones(e!.mayor90, 1) : "-"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>

            <TituloTarjeta titulo="Glosas aceptadas: saldo cartera − glosas"
              sub="Las glosas cargadas (cuentas 1303 subsanables y 1304 en conciliación) se restan del saldo de cada entidad. No tienen edad propia, por eso se descuentan del total." />
            {conGlosas.length ? (
              <Grid container spacing={3} sx={{ mt: 0 }}>
                <Grid item xs={12} lg={5}>
                  <Paper sx={cardSx}>
                    <TituloTarjeta titulo="Saldo vs. saldo neto de glosas" />
                    <Chart key={conGlosas.map((e) => e.nit).join(",")} type="bar"
                      height={Math.max(200, conGlosas.length * 52 + 60)} options={opcGlosas}
                      series={[
                        { name: "Saldo cartera", data: conGlosas.map((e) => e.cartera) },
                        { name: "Saldo − glosas", data: conGlosas.map((e) => e.neto) },
                      ]} />
                  </Paper>
                </Grid>
                <Grid item xs={12} lg={7}>
                  <Paper sx={cardSx}>
                    <TituloTarjeta titulo="Entidades con glosas" />
                    <TableContainer sx={{ border: "1px solid #e3eaf2", borderRadius: 3 }}>
                      <Table size="small" sx={{ "& td, & th": { py: 1.2, px: 1.2, fontSize: 14, whiteSpace: "nowrap" },
                        "& td:first-of-type, & th:first-of-type": { whiteSpace: "normal", minWidth: 150 } }}>
                        <TableHead>
                          <TableRow sx={{ bgcolor: "#EEF4FA", "& th": { fontWeight: 700, color: AZUL } }}>
                            <TableCell>Entidad</TableCell>
                            <TableCell align="right">Saldo cartera</TableCell>
                            <TableCell align="right">Glosas</TableCell>
                            <TableCell align="right">Saldo − glosas</TableCell>
                            <TableCell align="right">% glosa</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {conGlosas.map((e) => (
                            <TableRow key={e.nit} hover onClick={() => setNit((p) => (p === e.nit ? "" : e.nit))} sx={{ cursor: "pointer" }}>
                              <TableCell>{e.entidad}</TableCell>
                              <TableCell align="right">{mM(e.cartera)}</TableCell>
                              <TableCell align="right">{mM(e.glosas)}</TableCell>
                              <TableCell align="right" sx={{ fontWeight: 700, color: e.neto < 0 ? "error.main" : undefined }}>{mM(e.neto)}</TableCell>
                              <TableCell align="right">{pct(e.pctGlosa)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Paper>
                </Grid>
              </Grid>
            ) : (
              <Paper sx={{ ...cardSx, height: "auto", mt: 2 }}><Typography color="text.secondary">Ninguna entidad del filtro tiene glosas cargadas.</Typography></Paper>
            )}
          </Grid>
        </Grid>
      )}
    </Box>
  );
};

export default DashboardEstadoCartera;
