import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { getToken } from "../../config/token.jsx";
import CONFIG from "../../config/api";

const API = `${CONFIG.API_ENDPOINT}/gestion-facturacion/auditoria`;
const auth = () => ({ headers: { Authorization: `Token ${getToken()}` } });

type Vista = "medicos" | "lumier" | "sin_facturar" | "indicadores" | "tarifas" | "errores_resultados" | "medico_resultado";

interface MedicoResumen {
  cod_medico: number; medico: string; especialidad: string; lineas: number; honorario: number;
  facturado: number; pendientes: number; ok: number; glosas: number; glosado: number; con_alertas: number;
  sin_tarifa: number; hallazgos_lumier: number; cerrada: boolean; cerrada_por: string;
}
interface Resumen {
  periodo: string; medicos: MedicoResumen[]; total_honorarios: number;
  lumier: { cargado: boolean; estudios: number; hallazgos: number; pendientes: number };
}
interface Linea {
  sis_deta_id: number; estudio: number; fecha: string | null; paciente: string; tipo_id: string;
  documento: string; cups: string; descripcion: string; cantidad: number; contrato: string; grupo: string;
  factura: string; valor_facturado: number; tarifa: string; honorario_calculado: number;
  valor_ajustado: number | null; honorario: number; estado: "PENDIENTE" | "OK" | "GLOSA";
  observacion: string; auditado_por: string; alertas: string[]; sin_tarifa: boolean;
  lumier: { profesional: string; cups: string; examen: string } | null;
  categoria?: string;
  tipo: "SERVICIO" | "AGENDA"; por_horas: boolean; valor_glosa: number | null; valor_glosado: number;
  bloques: { inicio: string; fin: string; horas: number }[] | null;
  cod_medico?: number | null; cod_medico_zeus?: number | null; medico_agenda?: string;
  reasignado_por?: string; medico_resultado?: string;
  resultado?: ResultadoLinea;
  soportes?: { orden: Soporte; autorizacion: Soporte } | null;
}
// Cantidad facturada frente a la ORDEN / AUTORIZACION cargadas en GE (veredicto de la revisión IA)
interface Soporte {
  estado: "OK" | "EXCEDE" | "REVISAR" | "SIN_REVISAR" | "SIN_DOCUMENTO" | "NO_EXIGIDO";
  cantidad?: number | null; nota?: string;
}
const SOPORTE: Record<string, { texto: string; color: [string, string] }> = {
  OK: { texto: "Soporta la cantidad", color: ["#dcfce7", "#166534"] },
  EXCEDE: { texto: "Se factura más", color: ["#fee2e2", "#991b1b"] },
  REVISAR: { texto: "Por revisar", color: ["#fef3c7", "#92400e"] },
  SIN_REVISAR: { texto: "Sin revisión IA", color: ["#e0e7ff", "#3730a3"] },
  SIN_DOCUMENTO: { texto: "No cargada", color: ["#fee2e2", "#991b1b"] },
};
const estadoSoportes = (l: { soportes?: { orden: Soporte; autorizacion: Soporte } | null; cantidad: number }) => {
  const s = l.soportes;
  if (!s) return "NO_APLICA";
  const e = [s.orden.estado, s.autorizacion.estado];
  if (e.includes("EXCEDE")) return "EXCEDE";
  if (e.includes("SIN_DOCUMENTO")) return "SIN_DOCUMENTO";
  if (e.includes("REVISAR") && l.cantidad > 1) return "REVISAR";
  return "OK";
};
interface ResultadoLinea {
  estado: "OK" | "OTRO" | "PENDIENTE" | "SIN_LEER" | "SIN_MEDICO" | "NO_APLICA";
  firma?: string; leido?: string; clave?: string; decision?: string; cod_medico_resultado?: number | null;
  cantidad_resultado?: number; cantidad_sin_leer?: boolean;
  automatico?: boolean; reasignado_desde?: string;
}
// ¿El médico al que se le paga firma el resultado cargado en GE de la admisión?
const RESULTADO_LINEA: Record<string, { texto: string; color: [string, string] }> = {
  OK: { texto: "Firma el resultado", color: ["#dcfce7", "#166534"] },
  OTRO: { texto: "Lo firma otro médico", color: ["#fee2e2", "#991b1b"] },
  SIN_MEDICO: { texto: "Médico no identificado", color: ["#fef3c7", "#92400e"] },
  SIN_LEER: { texto: "Resultado sin leer", color: ["#e0e7ff", "#3730a3"] },
  PENDIENTE: { texto: "Pendiente de resultado", color: ["#f1f5f9", "#475569"] },
};
interface Detalle {
  periodo: string; cod_medico: number; medico: string; especialidad: string; cerrada: boolean;
  cerrada_por: string; lineas: Linea[]; tiene_formato_fisiatria: boolean;
  por_horas: boolean; valor_hora: number | null; leyendo_resultados?: boolean; tiene_lumier?: boolean;
}
interface Hallazgo {
  clave: string; tipo: string; fecha: string | null; paciente: string; documento: string; cups: string;
  examen: string; medico_zeus: string; medico_lumier: string; cups_lumier?: string; examen_lumier?: string;
  cod_medico_zeus: number | null; cod_medico_lumier: number | null; medico_lumier_zeus: string;
  estudio: number | null; decision: string; nota: string; validado_por: string; automatico?: boolean;
}
interface Tarifa {
  id: number; area: string; encabezado: string; cod_medico: number | null; medico: string; cups: string;
  descripcion: string; grupo: string; tipo: string; valor: number | null; porcentaje: number | null;
  max_puntos: number | null; escalas: string; por_unidad: boolean; solo_contrato: string;
  texto_original: string; activo: boolean; texto: string;
}
interface MedicoZeus { codigo: number; nombre: string; especialidad: string; }

const fmt = (n: number | null | undefined) =>
  n == null ? "—" : "$" + Math.round(n).toLocaleString("es-CO");
const fecha = (f: string | null) => (f ? f.split("-").reverse().join("/") : "—");
const mesAnterior = () => {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const nombreMes = (p: string) => {
  const [a, m] = p.split("-").map(Number);
  return new Date(a, m - 1, 1).toLocaleDateString("es-CO", { month: "long", year: "numeric" });
};
const errorDe = (e: any, defecto: string) => e?.response?.data?.error || defecto;

const TIPO_HALLAZGO: Record<string, { texto: string; color: [string, string] }> = {
  MEDICO_DIFERENTE: { texto: "Médico diferente", color: ["#fee2e2", "#991b1b"] },
  CUPS_DIFERENTE:   { texto: "Examen diferente", color: ["#ffedd5", "#9a3412"] },
  SOLO_LUMIER:      { texto: "Solo en Lumier",   color: ["#e0e7ff", "#3730a3"] },
  SOLO_ZEUS:        { texto: "No está en Lumier", color: ["#f1f5f9", "#475569"] },
};
const DECISION_TEXTO: Record<string, string> = {
  ZEUS: "Se paga al médico de Zeus", LUMIER: "Se paga al médico de Lumier",
  RESULTADO: "Se paga al médico del resultado", REVISADO: "Revisado", DESCARTADO: "Descartado",
};
const ESTADO_COLOR: Record<string, [string, string]> = {
  PENDIENTE: ["#f1f5f9", "#475569"], OK: ["#dcfce7", "#166534"], GLOSA: ["#fee2e2", "#991b1b"],
};
const GRUPO_TEXTO: Record<string, string> = {
  SANITAS: "Sanitas", ENTIDADES: "Entidades", PARTICULAR: "Particular", TODOS: "Todas",
};
const TIPO_TARIFA: Record<string, string> = {
  FIJO: "Valor fijo", PORCENTAJE: "% del valor facturado", POR_PUNTO: "Por punto", ESCALONADO: "Escalonado",
};

export function AuditoriaHonorarios() {
  const [vista, setVista] = useState<Vista>("medicos");
  const [periodo, setPeriodo] = useState(mesAnterior());
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [medicoSel, setMedicoSel] = useState<number | null>(null);
  // El médico abierto se maneja en Lumier (imágenes): solo entonces se muestra "Cargar informe de Lumier"
  const [medicoLumierSel, setMedicoLumierSel] = useState(false);
  const [medicoLumier, setMedicoLumier] = useState<string>("Todos");
  const lumierInput = useRef<HTMLInputElement>(null);

  const cargarResumen = useCallback(async () => {
    setCargando(true); setError("");
    try {
      const { data } = await axios.get(`${API}/resumen/`, { ...auth(), params: { periodo } });
      setResumen(data);
    } catch (e) {
      setError(errorDe(e, "No se pudo cargar la auditoría"));
    } finally {
      setCargando(false);
    }
  }, [periodo]);

  useEffect(() => { cargarResumen(); }, [cargarResumen]);

  const subirLumier = async (archivo: File) => {
    // El informe de Lumier es del mes de LECTURA (el mes auditado): trae también estudios de meses anteriores
    const form = new FormData(); form.append("archivo", archivo); form.append("periodo", periodo);
    setCargando(true); setError(""); setAviso("");
    try {
      const { data } = await axios.post(`${API}/lumier/cargar/`, form, auth());
      setAviso(`Lumier de ${nombreMes(data.periodo)} cargado: ${data.estudios} estudios leídos` +
        (data.de_meses_anteriores ? ` (${data.de_meses_anteriores} de meses anteriores, se pagan en este mes).` : ".") +
        (data.profesionales_sin_asociar?.length ? ` Sin asociar a un médico de Zeus: ${data.profesionales_sin_asociar.join(", ")}.` : ""));
      await cargarResumen();
    } catch (e) {
      setError(errorDe(e, "No se pudo cargar el archivo de Lumier"));
    } finally {
      setCargando(false);
      if (lumierInput.current) lumierInput.current.value = "";
    }
  };

  return (
    <div style={{ fontFamily: "inherit", maxWidth: 1500, margin: "0 auto" }}>
      <div style={{ background: "linear-gradient(135deg, #1e2d5a 0%, #2d1b69 100%)", padding: "18px 24px" }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: "#fff", margin: 0, letterSpacing: "0.04em", textTransform: "uppercase" }}>
          Auditoría de honorarios médicos
        </h1>
        <p style={{ color: "rgba(255,255,255,0.6)", margin: "4px 0 0", fontSize: 13 }}>
          Mes vencido · servicios de Zeus con la tarifa de cada médico · formato COM-F-002-V1
        </p>
      </div>

      <div style={{ display: "flex", gap: 0, background: "#fff", borderBottom: "1px solid #e2e8f0", paddingLeft: 16, flexWrap: "wrap" }}>
        {([
          ["medicos", "Médicos del mes"],
          ["lumier", `Hallazgos Lumier${resumen?.lumier.pendientes ? ` (${resumen.lumier.pendientes})` : ""}`],
          ["sin_facturar", "Sin facturar en SIESA"],
          ["indicadores", "Indicadores"],
          ["tarifas", "Tarifas"],
          ["errores_resultados", "Errores en resultados"],
          ["medico_resultado", "Médico del resultado"],
        ] as [Vista, string][]).map(([k, label]) => (
          <button key={k} onClick={() => { setVista(k); setMedicoSel(null); setMedicoLumier("Todos"); }} style={{
            padding: "12px 20px", border: "none", cursor: "pointer", background: "transparent", fontWeight: 600, fontSize: 14,
            color: vista === k ? "#6d28d9" : "#64748b",
            borderBottom: vista === k ? "3px solid #6d28d9" : "3px solid transparent", marginBottom: -1,
          }}>{label}</button>
        ))}
      </div>

      <div style={{ padding: "20px 24px" }}>
        {vista !== "tarifas" && vista !== "indicadores" && (
          <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 16 }}>
            <Filtro etiqueta="Mes auditado">
              <input type="month" value={periodo} onChange={e => { setPeriodo(e.target.value); setMedicoSel(null); }} style={inputStyle} />
            </Filtro>
            <div style={{ flex: 1 }} />
            {vista !== "errores_resultados" && vista !== "medico_resultado" && (medicoSel === null || medicoLumierSel) && <>
            <input ref={lumierInput} type="file" accept=".xlsx,.xls" style={{ display: "none" }}
              onChange={e => e.target.files?.[0] && subirLumier(e.target.files[0])} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
              <button onClick={() => lumierInput.current?.click()} style={btnStyle("#0f766e")} disabled={cargando}>
                Cargar informe de Lumier
              </button>
              <span style={{ fontSize: 11, color: "#94a3b8" }}>
                {resumen?.lumier.cargado ? `Lumier de ${nombreMes(periodo)}: ${resumen.lumier.estudios} estudios` : `Sin Lumier para ${nombreMes(periodo)}`}
              </span>
            </div>
            </>}
          </div>
        )}

        {error && <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} />}
        {aviso && <Mensaje color="#166534" fondo="#dcfce7" texto={aviso} onCerrar={() => setAviso("")} />}

        {vista === "medicos" && medicoSel === null && (
          <TablaMedicos resumen={resumen} cargando={cargando} periodo={periodo}
            onAbrir={setMedicoSel} onVerLumier={() => setVista("lumier")} />
        )}
        {vista === "medicos" && medicoSel !== null && (
          <DetalleMedico periodo={periodo} codMedico={medicoSel} onLumier={setMedicoLumierSel}
            onVolver={() => { setMedicoSel(null); setMedicoLumierSel(false); cargarResumen(); }}
            onVerLumier={() => { setMedicoLumier(String(medicoSel)); setMedicoSel(null); setVista("lumier"); }} />
        )}
        {vista === "lumier" && <HallazgosLumier periodo={periodo} onCambio={cargarResumen}
          medicoInicial={medicoLumier} />}
        {vista === "sin_facturar" && <SinFacturar periodo={periodo} />}
        {vista === "indicadores" && <Indicadores />}
        {vista === "tarifas" && <Tarifas periodo={periodo} />}
        {vista === "errores_resultados" && <ErroresResultados periodo={periodo} />}
        {vista === "medico_resultado" && <MedicoResultado periodo={periodo} onCambio={cargarResumen} />}
      </div>
    </div>
  );
}

export default AuditoriaHonorarios;

// ── Médicos del mes ─────────────────────────────────────────────────────────

function TablaMedicos({ resumen, cargando, periodo, onAbrir, onVerLumier }: {
  resumen: Resumen | null; cargando: boolean; periodo: string;
  onAbrir: (cod: number) => void; onVerLumier: () => void;
}) {
  const [buscar, setBuscar] = useState("");
  if (cargando && !resumen) return <Cargando />;
  if (!resumen) return null;
  const medicos = resumen.medicos.filter(m =>
    !buscar || `${m.medico} ${m.especialidad}`.toLowerCase().includes(buscar.toLowerCase()));
  const pendientes = resumen.medicos.reduce((s, m) => s + m.pendientes, 0);
  const cerradas = resumen.medicos.filter(m => m.cerrada).length;
  return (
    <>
      <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Kpi valor={fmt(resumen.total_honorarios)} texto={`Honorarios de ${nombreMes(periodo)}`} fondo="#ede9fe" color="#5b21b6" />
        <Kpi valor={`${cerradas} / ${resumen.medicos.length}`} texto="Auditorías cerradas" fondo="#dcfce7" color="#166534" />
        <Kpi valor={pendientes.toLocaleString("es-CO")} texto="Líneas por auditar" fondo="#fef3c7" color="#92400e" />
        <div onClick={onVerLumier} style={{ cursor: "pointer" }}>
          <Kpi valor={resumen.lumier.cargado ? String(resumen.lumier.pendientes) : "—"}
            texto={resumen.lumier.cargado ? "Hallazgos Lumier por validar" : "Lumier sin cargar"} fondo="#fee2e2" color="#991b1b" />
        </div>
        <div style={{ flex: 1 }} />
        <Filtro etiqueta="Buscar médico">
          <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Nombre o especialidad" style={inputStyle} />
        </Filtro>
      </div>
      <div style={tablaWrap}>
        <table style={tabla}>
          <thead>
            <tr style={thRow}>
              {["Médico", "Líneas", "Honorario", "Avance", "Alertas", "Sin tarifa", "Lumier", "Estado", ""].map(t => <th key={t} style={th}>{t}</th>)}
            </tr>
          </thead>
          <tbody>
            {medicos.map(m => {
              const avance = m.lineas ? Math.round(((m.ok + m.glosas) / m.lineas) * 100) : 0;
              return (
                <tr key={m.cod_medico} style={{ borderBottom: "1px solid #f1f5f9", cursor: "pointer" }} onClick={() => onAbrir(m.cod_medico)}>
                  <td style={td}>
                    <div style={{ fontWeight: 700, color: "#1e293b" }}>{m.medico}</div>
                    <div style={{ fontSize: 11, color: "#64748b" }}>{m.especialidad}</div>
                  </td>
                  <td style={tdNum}>{m.lineas}</td>
                  <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(m.honorario)}</td>
                  <td style={td}>
                    <div style={{ background: "#e2e8f0", borderRadius: 4, height: 6, width: 110 }}>
                      <div style={{ background: avance === 100 ? "#16a34a" : "#7c3aed", width: `${avance}%`, height: 6, borderRadius: 4 }} />
                    </div>
                    <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
                      {m.ok} OK · {m.glosas} glosas · {m.pendientes} pendientes
                    </div>
                  </td>
                  <td style={tdNum}>{m.con_alertas ? <Chip texto={String(m.con_alertas)} color={["#fef3c7", "#92400e"]} /> : "—"}</td>
                  <td style={tdNum}>{m.sin_tarifa ? <Chip texto={String(m.sin_tarifa)} color={["#fee2e2", "#991b1b"]} /> : "—"}</td>
                  <td style={tdNum}>{m.hallazgos_lumier ? <Chip texto={String(m.hallazgos_lumier)} color={["#fee2e2", "#991b1b"]} /> : "—"}</td>
                  <td style={td}>
                    {m.cerrada
                      ? <Chip texto={`Cerrada${m.cerrada_por ? ` · ${m.cerrada_por}` : ""}`} color={["#dcfce7", "#166534"]} />
                      : <Chip texto="En curso" color={["#f1f5f9", "#475569"]} />}
                  </td>
                  <td style={td}><button style={btnSmall("#6d28d9")}>Auditar</button></td>
                </tr>
              );
            })}
            {!medicos.length && <tr><td colSpan={9} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>Sin servicios en este mes</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Detalle de un médico ────────────────────────────────────────────────────

// Categorías del detalle del médico, en el orden del backend (services/honorarios.py CATEGORIAS)
const CATEGORIAS = ["CONSULTAS", "RADIOGRAFÍA (RX)", "RX COLUMNA TOTAL (x3)", "TOMOGRAFÍA (TAC)", "RESONANCIA", "ECOGRAFÍA", "DOPPLER",
  "MAMOGRAFÍA", "PET-CT", "OTRAS IMÁGENES", "PROCEDIMIENTOS", "BLOQUEOS", "ESTUDIOS DEL SUEÑO"];
const ordenCategoria = (c: string) => { const i = CATEGORIAS.indexOf(c); return i < 0 ? 99 : i; };

function DetalleMedico({ periodo, codMedico, onVolver, onVerLumier, onLumier }: {
  periodo: string; codMedico: number; onVolver: () => void; onVerLumier: () => void;
  onLumier?: (tiene: boolean) => void;
}) {
  const [det, setDet] = useState<Detalle | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [buscar, setBuscar] = useState("");
  const [estadoF, setEstadoF] = useState("Todos");
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [editando, setEditando] = useState<Linea | null>(null);
  const [plegadas, setPlegadas] = useState<Set<string>>(new Set());   // categorías ocultas en el detalle
  const [resultadoF, setResultadoF] = useState("Todos");
  const [soporteF, setSoporteF] = useState("Todos");

  const cargar = useCallback(async () => {
    setCargando(true); setError("");
    try {
      const { data } = await axios.get(`${API}/medico/${codMedico}/`, { ...auth(), params: { periodo } });
      setDet(data); setSel(new Set());
      onLumier?.(!!data.tiene_lumier);
    } catch (e) {
      setError(errorDe(e, "No se pudieron cargar las líneas"));
    } finally {
      setCargando(false);
    }
  }, [periodo, codMedico, onLumier]);
  useEffect(() => { cargar(); }, [cargar]);
  // Mientras se leen los resultados del médico, se recarga cada 20 segundos
  useEffect(() => {
    if (!det?.leyendo_resultados) return;
    const t = setTimeout(cargar, 20000);
    return () => clearTimeout(t);
  }, [det, cargar]);

  const leerResultados = async () => {
    setError("");
    try {
      await axios.post(`${API}/resultados-medico/leer/`, { periodo, cod_medico: codMedico }, auth());
      await cargar();
    } catch (e) {
      setError(errorDe(e, "No se pudo iniciar la lectura de resultados"));
    }
  };
  const resolverResultado = async (clave: string, decision: string) => {
    try {
      await axios.post(`${API}/lumier/resolver/`, { periodo, clave, decision }, auth());
      await cargar();
    } catch (e) {
      setError(errorDe(e, "No se pudo guardar"));
    }
  };

  const lineas = useMemo(() => (det?.lineas || []).filter(l =>
    (estadoF === "Todos" || l.estado === estadoF) &&
    (resultadoF === "Todos" || (l.resultado?.estado || "NO_APLICA") === resultadoF) &&
    (soporteF === "Todos" || estadoSoportes(l) === soporteF) &&
    (!soloAlertas || l.alertas.length > 0) &&
    (!buscar || `${l.paciente} ${l.documento} ${l.cups} ${l.descripcion} ${l.contrato} ${l.estudio}`.toLowerCase().includes(buscar.toLowerCase()))
  ), [det, estadoF, resultadoF, soporteF, soloAlertas, buscar]);

  const guardar = async (ids: number[], cambios: Record<string, any>) => {
    // Foto de cada línea (lo que se ve en pantalla) para los indicadores
    const fotos: Record<string, any> = {};
    (det?.lineas || []).filter(l => ids.includes(l.sis_deta_id)).forEach(l => {
      fotos[String(l.sis_deta_id)] = { honorario_calculado: l.honorario_calculado, cups: l.cups, descripcion: l.descripcion, contrato: l.contrato };
    });
    try {
      await axios.post(`${API}/linea/`, { periodo, cod_medico: codMedico, ids, lineas: fotos, ...cambios }, auth());
      await cargar();
      return true;
    } catch (e) {
      setError(errorDe(e, "No se pudo guardar"));
      return false;
    }
  };

  const cerrar = async (reabrir: boolean) => {
    if (!reabrir && !window.confirm("¿Cerrar la auditoría de este médico? Ya no se podrá editar hasta reabrirla.")) return;
    try {
      await axios.post(`${API}/cerrar/`, { periodo, cod_medico: codMedico, reabrir }, auth());
      await cargar();
    } catch (e) {
      setError(errorDe(e, "No se pudo cerrar"));
    }
  };

  const exportar = async (formato: string) => {
    try {
      const resp = await axios.get(`${API}/exportar/`, {
        ...auth(), params: { periodo, cod_medico: codMedico, formato }, responseType: "blob",
      });
      const url = URL.createObjectURL(resp.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Honorarios_${(det?.medico || "medico").replace(/\s+/g, "_")}_${periodo}${formato === "fisiatria" ? "_fisiatria" : ""}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("No se pudo generar el Excel");
    }
  };

  if (!det) return cargando ? <Cargando /> : (error ? <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} /> : null);

  const total = det.lineas.reduce((s, l) => s + l.honorario, 0);
  const pend = det.lineas.filter(l => l.estado === "PENDIENTE").length;
  const glosado = det.lineas.reduce((s, l) => s + (l.valor_glosado || 0), 0);
  const todosSel = lineas.length > 0 && lineas.every(l => sel.has(l.sis_deta_id));
  const bloqueada = det.cerrada;
  const agenda = lineas.filter(l => l.tipo === "AGENDA");
  const servicios = lineas.filter(l => l.tipo !== "AGENDA");
  // Servicios agrupados por categoría (RX, TAC, resonancia, consultas, bloqueos, estudios del sueño...)
  const grupos: [string, Linea[]][] = Object.entries(servicios.reduce((acc, l) => {
    const c = l.categoria || "PROCEDIMIENTOS";
    (acc[c] = acc[c] || []).push(l);
    return acc;
  }, {} as Record<string, Linea[]>)).sort((a, b) => ordenCategoria(a[0]) - ordenCategoria(b[0]));
  const horasMes = det.lineas.filter(l => l.tipo === "AGENDA").reduce((s, l) => s + l.cantidad, 0);
  const pendientesIds = det.lineas.filter(l => l.estado === "PENDIENTE").map(l => l.sis_deta_id);
  const okTodas = async () => {
    if (!pendientesIds.length) return;
    if (!window.confirm(`¿Marcar OK las ${pendientesIds.length} líneas pendientes de este médico? Las glosas ya registradas no cambian.`)) return;
    await guardar(pendientesIds, { estado: "OK" });
  };
  const celdaResultado = (l: Linea) => {
    const r = l.resultado;
    if (!r || r.estado === "NO_APLICA") return <span style={{ color: "#cbd5e1" }}>—</span>;
    const info = RESULTADO_LINEA[r.estado];
    return (
      <div>
        {r.reasignado_desde ? <>
          <Chip texto="Firma el resultado" color={RESULTADO_LINEA.OK.color} />
          <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
            En Zeus estaba a {r.reasignado_desde}{r.automatico ? "; se pasó sola a quien firma" : "; pasada a quien firma"}
          </div>
        </> : <Chip texto={r.decision ? `${info.texto} · ${DECISION_TEXTO[r.decision] || r.decision}${r.automatico ? " (automático)" : ""}` : info.texto}
          color={r.decision ? ["#f1f5f9", "#475569"] : info.color} />}
        {r.firma && r.estado !== "OK" && <div style={{ fontSize: 11, color: "#0f766e", marginTop: 3 }}>Firma: {r.firma}</div>}
        {r.estado === "SIN_MEDICO" && r.leido && <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 3 }}>Leído: {r.leido}</div>}
        {r.cantidad_resultado != null && <div style={{ marginTop: 4 }}>
          <Chip texto={`El resultado trae ${r.cantidad_resultado} (facturado ${l.cantidad})`} color={["#fee2e2", "#991b1b"]} />
        </div>}
        {r.cantidad_sin_leer && <div style={{ fontSize: 11, color: "#3730a3", marginTop: 3 }}>Falta contar la cantidad del resultado</div>}
        {!bloqueada && r.clave && (
          <div style={{ marginTop: 4, display: "flex", gap: 4, flexWrap: "wrap" }}>
            {r.automatico ? (
              <button style={btnSmall("#1e40af")} title="Devuelve la línea al médico agendado en Zeus"
                onClick={() => resolverResultado(r.clave!, "ZEUS")}>Dejar a Zeus</button>
            ) : r.decision ? (
              <button style={btnSmall("#94a3b8")} onClick={() => resolverResultado(r.clave!, "")}>Deshacer</button>
            ) : r.estado === "OTRO" ? <>
              {r.cod_medico_resultado && <button style={btnSmall("#0f766e")} title="Pasa la línea a la auditoría del médico que firma"
                onClick={() => resolverResultado(r.clave!, "RESULTADO")}>Pagar al del resultado</button>}
              <button style={btnSmall("#1e40af")} onClick={() => resolverResultado(r.clave!, "ZEUS")}>Dejar aquí</button>
            </> : (
              <button style={btnSmall("#16a34a")} onClick={() => resolverResultado(r.clave!, "REVISADO")}>Revisado</button>
            )}
          </div>
        )}
      </div>
    );
  };
  const conteoResultado = (e: string) => det.lineas.filter(l => l.resultado?.estado === e).length;
  // Por leer: resultados sin leer el médico, o de electrodiagnóstico sin contar nervios / extremidades
  const porLeer = det.lineas.filter(l => l.resultado?.estado === "SIN_LEER" || l.resultado?.cantidad_sin_leer).length;
  const fila = (l: Linea) => (
    <tr key={l.sis_deta_id} style={{ borderBottom: "1px solid #f1f5f9", background: l.estado === "GLOSA" ? "#fff7f7" : l.por_horas ? "#fafafa" : undefined }}>
      <td style={td}>
        {!bloqueada && <input type="checkbox" checked={sel.has(l.sis_deta_id)} onChange={() => {
          const n = new Set(sel); n.has(l.sis_deta_id) ? n.delete(l.sis_deta_id) : n.add(l.sis_deta_id); setSel(n);
        }} />}
      </td>
      <td style={{ ...td, whiteSpace: "nowrap" }}>
        {fecha(l.fecha)}
        {l.tipo !== "AGENDA" && <div style={{ fontSize: 11, color: "#94a3b8" }}>Est. {l.estudio}</div>}
      </td>
      {l.tipo === "AGENDA" ? (
        <td style={td} colSpan={2}>
          <div style={{ fontWeight: 600, color: "#1e293b" }}>Horas de agenda</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
            {(l.bloques || []).map(b => <Chip key={b.inicio} texto={`${b.inicio} – ${b.fin} · ${b.horas} h`} color={["#e0f2fe", "#075985"]} />)}
          </div>
          {l.observacion && <div style={{ fontSize: 11, color: "#7c2d12", marginTop: 4 }}>📝 {l.observacion}</div>}
        </td>
      ) : <>
        <td style={td}>
          <div style={{ fontWeight: 600, color: "#1e293b" }}>{l.paciente}</div>
          <div style={{ fontSize: 11, color: "#64748b" }}>{l.tipo_id} {l.documento}</div>
        </td>
        <td style={{ ...td, maxWidth: 300 }}>
          <div><b>{l.cups}</b> {l.descripcion}</div>
          {l.medico_agenda && (
            <div style={{ marginTop: 4 }}>
              <Chip texto={l.reasignado_por === "RESULTADO"
                ? `Firma el resultado: ${l.medico_resultado} · agendado en Zeus a: ${l.medico_agenda}`
                : `Leído en Lumier${l.lumier ? ` por ${l.lumier.profesional}` : ""} · en la agenda de Zeus: ${l.medico_agenda}`} color={["#e0f2fe", "#075985"]} />
            </div>
          )}
          {l.alertas.length > 0 && (
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
              {l.alertas.map(a => <Chip key={a} texto={a} color={a.startsWith("Lumier") || a.startsWith("No está") ? ["#fee2e2", "#991b1b"] : ["#fef3c7", "#92400e"]} />)}
            </div>
          )}
          {l.observacion && <div style={{ fontSize: 11, color: "#7c2d12", marginTop: 4 }}>📝 {l.observacion}</div>}
        </td>
      </>}
      <td style={tdNum}>
        {l.tipo === "AGENDA" ? `${l.cantidad} h` : l.cantidad}
        {l.soportes && (["orden", "autorizacion"] as const).filter(t => l.soportes![t].estado !== "NO_EXIGIDO").map(t => {
          const s = l.soportes![t];
          const marca = s.estado === "OK" ? "✓" : s.estado === "EXCEDE" ? "✗" : s.estado === "SIN_DOCUMENTO" ? "—" : "?";
          return (
            <div key={t} title={`${t === "orden" ? "Orden" : "Autorización"}: ${SOPORTE[s.estado].texto}${s.cantidad != null ? ` (${s.cantidad})` : ""}${s.nota ? ` · ${s.nota}` : ""}`}
              style={{ fontSize: 10, fontWeight: 600, whiteSpace: "nowrap", marginTop: 2, color: SOPORTE[s.estado].color[1] }}>
              {t === "orden" ? "Ord" : "Aut"} {marca}{s.cantidad != null ? ` ${s.cantidad}` : ""}
            </div>
          );
        })}
      </td>
      <td style={td}>
        {l.tipo === "AGENDA" ? <span style={{ color: "#94a3b8" }}>—</span> : <>
          <div style={{ fontSize: 12 }}>{l.contrato}</div>
          <div style={{ fontSize: 11, color: "#64748b" }}>{GRUPO_TEXTO[l.grupo]}{l.factura ? ` · ${l.factura}` : ""}</div>
        </>}
      </td>
      <td style={tdNum}>{l.tipo === "AGENDA" ? "—" : fmt(l.valor_facturado)}</td>
      <td style={{ ...td, fontSize: 12, color: l.por_horas ? "#0369a1" : "#475569" }}>{l.tarifa || <span style={{ color: "#991b1b" }}>Sin tarifa</span>}</td>
      <td style={{ ...tdNum, fontWeight: 700 }}>
        {fmt(l.honorario)}
        {(l.valor_ajustado != null || (l.estado === "GLOSA" && l.valor_glosa != null)) &&
          <div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 400, textDecoration: "line-through" }}>{fmt(l.honorario_calculado)}</div>}
        {l.estado === "GLOSA" && l.valor_glosado > 0 && <div style={{ fontSize: 11, color: "#991b1b", fontWeight: 600 }}>Glosa {fmt(l.valor_glosado)}</div>}
      </td>
      <td style={td}>
        <Chip texto={l.estado === "PENDIENTE" ? "Pendiente" : l.estado === "OK" ? "OK" : (l.valor_glosa != null ? "Glosa parcial" : "Glosa")} color={ESTADO_COLOR[l.estado]} />
        {l.auditado_por && <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>{l.auditado_por}</div>}
      </td>
      <td style={{ ...td, minWidth: 150, maxWidth: 220 }}>{celdaResultado(l)}</td>
      <td style={{ ...td, whiteSpace: "nowrap" }}>
        {!bloqueada && (
          <>
            {l.estado !== "OK" && <button style={btnSmall("#16a34a")} onClick={() => guardar([l.sis_deta_id], { estado: "OK" })}>OK</button>}
            <button style={btnSmall("#7c3aed")} onClick={() => setEditando(l)}>Glosa / ajuste</button>
          </>
        )}
      </td>
    </tr>
  );
  const encabezadoTabla = (lista: Linea[]) => {
    const todas = lista.length > 0 && lista.every(l => sel.has(l.sis_deta_id));
    return (
      <thead>
        <tr style={thRow}>
          <th style={th}>
            {!bloqueada && <input type="checkbox" checked={todas} onChange={() => {
              const n = new Set(sel);
              lista.forEach(l => todas ? n.delete(l.sis_deta_id) : n.add(l.sis_deta_id));
              setSel(n);
            }} />}
          </th>
          {["Fecha", "Paciente", "Servicio", "Cant.", "Contrato", "Facturado", "Tarifa", "Honorario", "Estado", "Resultado", ""].map(t => <th key={t} style={th}>{t}</th>)}
        </tr>
      </thead>
    );
  };

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <button onClick={onVolver} style={btnStyle("#64748b")}>← Médicos</button>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, color: "#1e293b" }}>{det.medico}</div>
          <div style={{ fontSize: 12, color: "#64748b" }}>{det.especialidad} · {nombreMes(periodo)}</div>
        </div>
        <div style={{ flex: 1 }} />
        <button onClick={leerResultados} disabled={det.leyendo_resultados || porLeer === 0}
          style={{ ...btnStyle("#0f766e"), opacity: det.leyendo_resultados || porLeer === 0 ? 0.6 : 1 }}
          title="Lee quién firma los resultados de este médico que aún no se han leído (los ya leídos no se vuelven a leer)">
          {det.leyendo_resultados ? "Leyendo resultados…" : `Leer resultados (${porLeer})`}
        </button>
        {det.tiene_lumier && <button onClick={onVerLumier} style={btnStyle("#b91c1c")}>Hallazgos Lumier del médico</button>}
        <button onClick={() => exportar("general")} style={btnStyle("#0f766e")}>Exportar formato</button>
        {det.tiene_formato_fisiatria && <button onClick={() => exportar("fisiatria")} style={btnStyle("#0f766e")}>Formato Fisiatría</button>}
        {bloqueada
          ? <button onClick={() => cerrar(true)} style={btnStyle("#b45309")}>Reabrir auditoría</button>
          : <button onClick={() => cerrar(false)} style={btnStyle("#16a34a")} disabled={pend > 0}
              title={pend ? `Faltan ${pend} líneas por auditar` : ""}>Cerrar auditoría</button>}
      </div>

      {error && <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} />}
      {bloqueada && <Mensaje color="#166534" fondo="#dcfce7" texto={`Auditoría cerrada${det.cerrada_por ? ` por ${det.cerrada_por}` : ""}. Reábrala para hacer cambios.`} />}

      <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Kpi valor={fmt(total)} texto="Honorario a pagar" fondo="#ede9fe" color="#5b21b6" />
        <Kpi valor={String(det.lineas.length)} texto="Líneas" fondo="#f8fafc" color="#1e293b" />
        <Kpi valor={String(pend)} texto="Pendientes" fondo="#fef3c7" color="#92400e" />
        <Kpi valor={fmt(glosado)} texto="Glosado" fondo="#fee2e2" color="#991b1b" />
        {(["OK", "OTRO", "PENDIENTE", "SIN_LEER"] as const).filter(e => e !== "SIN_LEER" || conteoResultado(e) > 0).map(e => (
          <div key={e} onClick={() => setResultadoF(resultadoF === e ? "Todos" : e)} title="Filtrar por resultado"
            style={{ cursor: "pointer", outline: resultadoF === e ? "2px solid #6d28d9" : "none", borderRadius: 10 }}>
            <Kpi valor={String(conteoResultado(e))} texto={RESULTADO_LINEA[e].texto} fondo={RESULTADO_LINEA[e].color[0]} color={RESULTADO_LINEA[e].color[1]} />
          </div>
        ))}
        {(["EXCEDE", "SIN_DOCUMENTO", "REVISAR"] as const).map(e => ({ e, n: det.lineas.filter(l => estadoSoportes(l) === e).length }))
          .filter(x => x.n > 0).map(({ e, n }) => (
          <div key={e} onClick={() => setSoporteF(soporteF === e ? "Todos" : e)} title="Filtrar por orden / autorización"
            style={{ cursor: "pointer", outline: soporteF === e ? "2px solid #6d28d9" : "none", borderRadius: 10 }}>
            <Kpi valor={String(n)} texto={e === "EXCEDE" ? "Cantidad mayor a orden/autorización" : e === "SIN_DOCUMENTO" ? "Sin orden o autorización" : "Cantidad por confirmar"}
              fondo={SOPORTE[e].color[0]} color={SOPORTE[e].color[1]} />
          </div>
        ))}
        {det.por_horas && <Kpi valor={`${horasMes} h`} texto={`Agenda × ${fmt(det.valor_hora)} la hora`} fondo="#e0f2fe" color="#075985" />}
        <div style={{ flex: 1 }} />
        <Filtro etiqueta="Buscar">
          <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Paciente, documento, CUPS, estudio" style={inputStyle} />
        </Filtro>
        <Filtro etiqueta="Estado" flex="0 1 150px">
          <select value={estadoF} onChange={e => setEstadoF(e.target.value)} style={selectStyle}>
            {["Todos", "PENDIENTE", "OK", "GLOSA"].map(o => <option key={o} value={o}>{o === "Todos" ? "Todos" : o === "PENDIENTE" ? "Pendiente" : o === "OK" ? "OK" : "Glosa"}</option>)}
          </select>
        </Filtro>
        <Filtro etiqueta="Resultado" flex="0 1 190px">
          <select value={resultadoF} onChange={e => setResultadoF(e.target.value)} style={selectStyle}>
            <option value="Todos">Todos</option>
            {Object.entries(RESULTADO_LINEA).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
          </select>
        </Filtro>
        <Filtro etiqueta="Orden / autorización" flex="0 1 200px">
          <select value={soporteF} onChange={e => setSoporteF(e.target.value)} style={selectStyle}>
            <option value="Todos">Todos</option>
            <option value="OK">Cantidad soportada</option>
            <option value="EXCEDE">Se factura más de lo soportado</option>
            <option value="SIN_DOCUMENTO">Sin orden o autorización</option>
            <option value="REVISAR">Cantidad por confirmar</option>
          </select>
        </Filtro>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#475569", paddingBottom: 8 }}>
          <input type="checkbox" checked={soloAlertas} onChange={e => setSoloAlertas(e.target.checked)} /> Solo con alertas
        </label>
      </div>

      {!bloqueada && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
          <button style={btnStyle("#16a34a")} onClick={okTodas} disabled={!pendientesIds.length}
            title="Marca OK todas las líneas pendientes del médico; luego glose solo las que tengan novedad">
            OK a todas las pendientes ({pendientesIds.length})
          </button>
          <button style={btnStyle("#7c3aed")} onClick={() => setSel(todosSel ? new Set() : new Set(lineas.map(l => l.sis_deta_id)))}>
            {todosSel ? "Quitar selección" : `Seleccionar todas (${lineas.length})`}
          </button>
        </div>
      )}

      {!bloqueada && sel.size > 0 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, background: "#f5f3ff", padding: "8px 12px", borderRadius: 8 }}>
          <span style={{ fontSize: 13, color: "#5b21b6", fontWeight: 600 }}>{sel.size} seleccionadas</span>
          <button style={btnSmall("#16a34a")} onClick={() => guardar(Array.from(sel), { estado: "OK" })}>Marcar OK</button>
          <button style={btnSmall("#64748b")} onClick={() => guardar(Array.from(sel), { estado: "PENDIENTE" })}>Volver a pendiente</button>
          <button style={btnSmall("#94a3b8")} onClick={() => setSel(new Set())}>Quitar selección</button>
        </div>
      )}

      {det.por_horas && (
        <>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#075985", margin: "4px 0 6px" }}>
            Horas de agenda del mes · se pagan {fmt(det.valor_hora)} por hora (las consultas van incluidas)
          </div>
          <div style={{ ...tablaWrap, marginBottom: 18 }}>
            <table style={tabla}>
              {encabezadoTabla(agenda)}
              <tbody>
                {agenda.map(fila)}
                {!agenda.length && <tr><td colSpan={12} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>Sin agenda en Zeus para este mes</td></tr>}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#475569", margin: "4px 0 6px" }}>Servicios del mes</div>
        </>
      )}
      <div style={tablaWrap}>
        <table style={tabla}>
          {encabezadoTabla(servicios)}
          <tbody>
            {grupos.length > 1 ? grupos.map(([cat, ls]) => {
              const plegada = plegadas.has(cat);
              const todasGrupo = !bloqueada && ls.every(l => sel.has(l.sis_deta_id));
              return (
                <React.Fragment key={cat}>
                  <tr style={{ background: "#f1f5f9", borderTop: "2px solid #e2e8f0" }}>
                    <td style={td}>
                      {!bloqueada && <input type="checkbox" checked={todasGrupo} title={`Seleccionar ${cat}`} onChange={() => {
                        const n = new Set(sel);
                        ls.forEach(l => todasGrupo ? n.delete(l.sis_deta_id) : n.add(l.sis_deta_id));
                        setSel(n);
                      }} />}
                    </td>
                    <td colSpan={11} style={{ ...td, padding: "8px 12px" }}>
                      <button
                        onClick={() => { const n = new Set(plegadas); plegada ? n.delete(cat) : n.add(cat); setPlegadas(n); }}
                        aria-expanded={!plegada}
                        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left" }}
                      >
                        <span style={{ fontSize: 11, color: "#64748b", width: 12 }}>{plegada ? "▶" : "▼"}</span>
                        <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 13, letterSpacing: "0.03em" }}>{cat}</span>
                        <span style={{ fontSize: 12, color: "#64748b" }}>
                          {ls.length} líneas · {ls.filter(l => l.estado === "PENDIENTE").length} pendientes
                        </span>
                        <span style={{ marginLeft: "auto", fontWeight: 700, color: "#5b21b6", fontSize: 13 }}>
                          {fmt(ls.reduce((a, l) => a + l.honorario, 0))}
                        </span>
                      </button>
                    </td>
                  </tr>
                  {!plegada && ls.map(fila)}
                </React.Fragment>
              );
            }) : servicios.map(fila)}
            {!servicios.length && <tr><td colSpan={12} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>Sin líneas con estos filtros</td></tr>}
          </tbody>
        </table>
      </div>

      {editando && (
        <EditarLinea linea={editando} onCerrar={() => setEditando(null)}
          onGuardar={async cambios => { if (await guardar([editando.sis_deta_id], cambios)) setEditando(null); }} />
      )}
    </>
  );
}

function EditarLinea({ linea, onCerrar, onGuardar }: {
  linea: Linea; onCerrar: () => void; onGuardar: (c: Record<string, any>) => void;
}) {
  const [estado, setEstado] = useState<string>(linea.estado === "PENDIENTE" ? "GLOSA" : linea.estado);
  const [obs, setObs] = useState(linea.observacion);
  const [ajuste, setAjuste] = useState(linea.valor_ajustado != null ? String(linea.valor_ajustado) : "");
  const [glosa, setGlosa] = useState(linea.valor_glosa != null ? String(linea.valor_glosa) : "");
  const base = linea.valor_ajustado != null ? linea.valor_ajustado : linea.honorario_calculado;
  const glosaNum = glosa === "" ? base : Math.min(Number(glosa), base);
  const falta = estado === "GLOSA" && (!obs.trim() || (glosa !== "" && Number(glosa) <= 0));
  return (
    <Modal titulo={`${linea.cups} · ${linea.paciente}`} onCerrar={onCerrar}>
      <div style={{ fontSize: 13, color: "#475569", marginBottom: 12 }}>
        {linea.descripcion}<br />
        Honorario calculado: <b>{fmt(linea.honorario_calculado)}</b> {linea.tarifa && `(${linea.tarifa})`}
      </div>
      <Filtro etiqueta="Resultado" flex="1">
        <div style={{ display: "flex", gap: 8 }}>
          {[["OK", "OK (se paga)"], ["GLOSA", "Glosa"], ["PENDIENTE", "Pendiente"]].map(([v, t]) => (
            <label key={v} style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 13 }}>
              <input type="radio" checked={estado === v} onChange={() => setEstado(v)} /> {t}
            </label>
          ))}
        </div>
      </Filtro>
      {estado === "GLOSA" && (
        <div style={{ marginTop: 12 }}>
          <Filtro etiqueta="Valor a glosar (vacío = se glosa todo)" flex="1">
            <input value={glosa} onChange={e => setGlosa(e.target.value.replace(/[^\d]/g, ""))} placeholder={String(Math.round(base))} style={inputStyle} />
          </Filtro>
          <div style={{ fontSize: 12, color: "#475569", marginTop: 6 }}>
            Se glosa <b style={{ color: "#991b1b" }}>{fmt(glosaNum)}</b> · se paga <b style={{ color: "#166534" }}>{fmt(Math.max(base - glosaNum, 0))}</b>
          </div>
        </div>
      )}
      {estado !== "GLOSA" && (
        <div style={{ marginTop: 12 }}>
          <Filtro etiqueta="Valor ajustado (opcional, reemplaza el calculado)" flex="1">
            <input value={ajuste} onChange={e => setAjuste(e.target.value.replace(/[^\d]/g, ""))} placeholder={String(linea.honorario_calculado)} style={inputStyle} />
          </Filtro>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <Filtro etiqueta={estado === "GLOSA" ? "Motivo de la glosa (obligatorio)" : "Observación"} flex="1">
          <textarea value={obs} onChange={e => setObs(e.target.value)} rows={3} style={{ ...inputStyle, width: "100%", resize: "vertical" }} />
        </Filtro>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
        <button onClick={onCerrar} style={btnStyle("#94a3b8")}>Cancelar</button>
        <button disabled={falta} onClick={() => onGuardar({
          estado, observacion: obs,
          ...(estado === "GLOSA" ? { valor_glosa: glosa === "" ? null : Number(glosa) } : { valor_ajustado: ajuste === "" ? null : Number(ajuste) }),
        })} style={{ ...btnStyle("#6d28d9"), opacity: falta ? 0.5 : 1 }}>Guardar</button>
      </div>
    </Modal>
  );
}

// ── Hallazgos Lumier ────────────────────────────────────────────────────────

function HallazgosLumier({ periodo, onCambio, medicoInicial = "Todos" }: {
  periodo: string; onCambio: () => void; medicoInicial?: string;
}) {
  const [datos, setDatos] = useState<{ cargado: boolean; estudios: number; hallazgos: Hallazgo[] } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [tipoF, setTipoF] = useState("Todos");
  const [estadoF, setEstadoF] = useState("Pendientes");
  const [medicoF, setMedicoF] = useState(medicoInicial);
  const [notas, setNotas] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const { data } = await axios.get(`${API}/lumier/hallazgos/`, { ...auth(), params: { periodo } });
      setDatos(data);
    } catch (e) {
      setError(errorDe(e, "No se pudieron cargar los hallazgos"));
    } finally {
      setCargando(false);
    }
  }, [periodo]);
  useEffect(() => { cargar(); }, [cargar]);

  const resolver = async (h: Hallazgo, decision: string) => {
    try {
      await axios.post(`${API}/lumier/resolver/`, { periodo, clave: h.clave, decision, nota: notas[h.clave] ?? h.nota }, auth());
      await cargar(); onCambio();
    } catch (e) {
      setError(errorDe(e, "No se pudo guardar"));
    }
  };

  if (cargando && !datos) return <Cargando />;
  if (!datos) return null;
  if (!datos.cargado) return (
    <Mensaje color="#475569" fondo="#f1f5f9" texto={`No se ha cargado el informe de Lumier de ${nombreMes(periodo)}. Use "Cargar informe de Lumier" arriba.`} />
  );
  // Médicos por código de Zeus (Lumier escribe el nombre distinto: 'William  García  Rossi')
  const nombresMedico = new Map<string, string>();
  datos.hallazgos.forEach(h => {
    if (h.cod_medico_zeus) nombresMedico.set(String(h.cod_medico_zeus), h.medico_zeus);
    if (h.cod_medico_lumier) nombresMedico.set(String(h.cod_medico_lumier), h.medico_lumier_zeus || h.medico_lumier);
  });
  const medicos = Array.from(nombresMedico.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  const delMedico = (h: Hallazgo) =>
    medicoF === "Todos" || String(h.cod_medico_zeus) === medicoF || String(h.cod_medico_lumier) === medicoF;
  const lista = datos.hallazgos.filter(h =>
    (tipoF === "Todos" || h.tipo === tipoF) &&
    (estadoF === "Todos" || (estadoF === "Pendientes" ? !h.decision : !!h.decision)) && delMedico(h));
  const conteo = (t: string) => datos.hallazgos.filter(h => h.tipo === t && !h.decision && delMedico(h)).length;

  return (
    <>
      {error && <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} />}
      <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
        {Object.entries(TIPO_HALLAZGO).map(([k, v]) => (
          <div key={k} onClick={() => setTipoF(tipoF === k ? "Todos" : k)} style={{ cursor: "pointer", outline: tipoF === k ? "2px solid #6d28d9" : "none", borderRadius: 10 }}>
            <Kpi valor={String(conteo(k))} texto={v.texto} fondo={v.color[0]} color={v.color[1]} />
          </div>
        ))}
        <div style={{ flex: 1 }} />
        <Filtro etiqueta="Médico">
          <select value={medicoF} onChange={e => setMedicoF(e.target.value)} style={selectStyle}>
            <option value="Todos">Todos</option>
            {medicos.map(([cod, nombre]) => <option key={cod} value={cod}>{nombre}</option>)}
          </select>
        </Filtro>
        <Filtro etiqueta="Estado" flex="0 1 160px">
          <select value={estadoF} onChange={e => setEstadoF(e.target.value)} style={selectStyle}>
            {["Pendientes", "Validados", "Todos"].map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </Filtro>
      </div>
      <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 10px" }}>
        Cruce por documento del paciente, CUPS y fecha (±5 días). "Médico diferente": el radiólogo que leyó en Lumier no es el médico de la línea en Zeus.
        Se paga automáticamente al de Lumier (es quien leyó el examen) y la línea pasa a la auditoría de ese médico; use "Pagar a Zeus" solo si hay que dejarla al de Zeus.
      </p>
      <div style={tablaWrap}>
        <table style={tabla}>
          <thead>
            <tr style={thRow}>{["Tipo", "Fecha", "Paciente", "Zeus", "Lumier", "Validación"].map(t => <th key={t} style={th}>{t}</th>)}</tr>
          </thead>
          <tbody>
            {lista.map(h => (
              <tr key={h.clave} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={td}><Chip texto={TIPO_HALLAZGO[h.tipo]?.texto || h.tipo} color={TIPO_HALLAZGO[h.tipo]?.color || ["#f1f5f9", "#475569"]} /></td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{fecha(h.fecha)}{h.estudio && <div style={{ fontSize: 11, color: "#94a3b8" }}>Est. {h.estudio}</div>}</td>
                <td style={td}><div style={{ fontWeight: 600 }}>{h.paciente}</div><div style={{ fontSize: 11, color: "#64748b" }}>{h.documento}</div></td>
                <td style={{ ...td, maxWidth: 260 }}>
                  {h.tipo === "SOLO_LUMIER" ? <span style={{ color: "#94a3b8" }}>—</span> : <>
                    <div style={{ fontSize: 12 }}><b>{h.cups}</b> {h.examen}</div>
                    <div style={{ fontSize: 12, color: "#1e40af", marginTop: 2 }}>{h.medico_zeus}</div>
                  </>}
                </td>
                <td style={{ ...td, maxWidth: 260 }}>
                  {h.tipo === "SOLO_ZEUS" ? <span style={{ color: "#94a3b8" }}>—</span> : <>
                    {(h.tipo === "SOLO_LUMIER" || h.tipo === "CUPS_DIFERENTE") && (
                      <div style={{ fontSize: 12 }}><b>{h.cups_lumier || h.cups}</b> {h.examen_lumier || h.examen}</div>
                    )}
                    <div style={{ fontSize: 12, color: "#0f766e", marginTop: 2 }}>{h.medico_lumier}</div>
                  </>}
                </td>
                <td style={{ ...td, minWidth: 260 }}>
                  {h.decision ? (
                    <div>
                      <Chip texto={DECISION_TEXTO[h.decision] + (h.automatico ? " (automático)" : "")} color={["#dcfce7", "#166534"]} />
                      {h.nota && <div style={{ fontSize: 11, color: "#475569", marginTop: 3 }}>{h.nota}</div>}
                      <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>{h.validado_por}
                        {h.automatico
                          ? <button style={{ ...btnSmall("#1e40af"), marginLeft: 6 }} onClick={() => resolver(h, "ZEUS")}>Pagar a Zeus</button>
                          : <button style={{ ...btnSmall("#94a3b8"), marginLeft: 6 }} onClick={() => resolver(h, "")}>Deshacer</button>}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <input value={notas[h.clave] ?? ""} onChange={e => setNotas({ ...notas, [h.clave]: e.target.value })}
                        placeholder="Nota (opcional)" style={{ ...inputStyle, width: "100%", marginBottom: 4, padding: "4px 8px", fontSize: 12 }} />
                      {h.tipo === "MEDICO_DIFERENTE" ? <>
                        <button style={btnSmall("#1e40af")} onClick={() => resolver(h, "ZEUS")}>Pagar a Zeus</button>
                        <button style={btnSmall("#0f766e")} onClick={() => resolver(h, "LUMIER")}>Pagar a Lumier</button>
                      </> : <>
                        <button style={btnSmall("#16a34a")} onClick={() => resolver(h, "REVISADO")}>Revisado</button>
                        <button style={btnSmall("#94a3b8")} onClick={() => resolver(h, "DESCARTADO")}>Descartar</button>
                      </>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {!lista.length && <tr><td colSpan={6} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>Sin hallazgos con estos filtros</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Tarifas ─────────────────────────────────────────────────────────────────

function Tarifas({ periodo }: { periodo: string }) {
  const [tarifas, setTarifas] = useState<Tarifa[]>([]);
  const [verSinTarifa, setVerSinTarifa] = useState(false);
  const [inicial, setInicial] = useState<Partial<Tarifa> | null>(null);
  const [medicosZeus, setMedicosZeus] = useState<MedicoZeus[]>([]);
  const [buscar, setBuscar] = useState("");
  const [medicoF, setMedicoF] = useState("Todos");
  const [areaF, setAreaF] = useState("Todas");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState<string[]>([]);
  const [editando, setEditando] = useState<Tarifa | null>(null);
  const [nueva, setNueva] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    try {
      const [t, m] = await Promise.all([
        axios.get(`${API}/tarifas/`, auth()), axios.get(`${API}/medicos/`, auth()),
      ]);
      setTarifas(t.data.tarifas); setMedicosZeus(m.data.medicos);
    } catch (e) {
      setError(errorDe(e, "No se pudieron cargar las tarifas"));
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const importar = async (archivo: File) => {
    if (tarifas.length && !window.confirm("Se reemplazarán todas las tarifas por las del Excel (las asignaciones de médico hechas a mano se conservan). ¿Continuar?")) {
      if (input.current) input.current.value = "";
      return;
    }
    const form = new FormData(); form.append("archivo", archivo);
    try {
      const { data } = await axios.post(`${API}/tarifas/importar/`, form, auth());
      setAviso([`${data.tarifas} tarifas importadas.`, ...data.avisos]);
      await cargar();
    } catch (e) {
      setError(errorDe(e, "No se pudo importar el Excel"));
    } finally {
      if (input.current) input.current.value = "";
    }
  };

  const asignar = async (encabezado: string, cod: string) => {
    try {
      await axios.post(`${API}/tarifas/asignar-medico/`, { encabezado, cod_medico: cod }, auth());
      await cargar();
    } catch (e) {
      setError(errorDe(e, "No se pudo asignar el médico"));
    }
  };

  const encabezados = useMemo(() => {
    const m = new Map<string, { encabezado: string; cod: number | null; medico: string; area: string }>();
    tarifas.forEach(t => m.set(t.encabezado, { encabezado: t.encabezado, cod: t.cod_medico, medico: t.medico, area: t.area }));
    return Array.from(m.values()).sort((a, b) => a.encabezado.localeCompare(b.encabezado));
  }, [tarifas]);
  const areas = Array.from(new Set(tarifas.map(t => t.area))).sort();
  const lista = tarifas.filter(t =>
    (medicoF === "Todos" || t.encabezado === medicoF) && (areaF === "Todas" || t.area === areaF) &&
    (!buscar || `${t.cups} ${t.descripcion} ${t.medico}`.toLowerCase().includes(buscar.toLowerCase())));
  const sinMedico = encabezados.filter(e => e.cod == null);

  return (
    <>
      {error && <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} />}
      {aviso.length > 0 && (
        <div style={{ background: "#fef9c3", color: "#713f12", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 13 }}>
          {aviso.map((a, i) => <div key={i}>{i === 0 ? <b>{a}</b> : `• ${a}`}</div>)}
          <button style={{ ...btnSmall("#a16207"), marginTop: 6 }} onClick={() => setAviso([])}>Cerrar</button>
        </div>
      )}
      <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Filtro etiqueta="Buscar"><input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="CUPS o descripción" style={inputStyle} /></Filtro>
        <Filtro etiqueta="Hoja del Excel" flex="0 1 180px">
          <select value={areaF} onChange={e => setAreaF(e.target.value)} style={selectStyle}>
            <option value="Todas">Todas</option>{areas.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </Filtro>
        <Filtro etiqueta="Médico">
          <select value={medicoF} onChange={e => setMedicoF(e.target.value)} style={selectStyle}>
            <option value="Todos">Todos ({tarifas.length})</option>
            {encabezados.map(e => <option key={e.encabezado} value={e.encabezado}>{e.medico || e.encabezado}</option>)}
          </select>
        </Filtro>
        <div style={{ flex: 1 }} />
        <button onClick={() => setVerSinTarifa(!verSinTarifa)} style={btnStyle(verSinTarifa ? "#64748b" : "#b91c1c")}>
          {verSinTarifa ? "Ocultar CUPS sin tarifa" : `CUPS sin tarifa (${nombreMes(periodo)})`}
        </button>
        <button onClick={() => setNueva(true)} style={btnStyle("#6d28d9")}>Nueva tarifa</button>
        <input ref={input} type="file" accept=".xlsx" style={{ display: "none" }} onChange={e => e.target.files?.[0] && importar(e.target.files[0])} />
        <button onClick={() => input.current?.click()} style={btnStyle("#0f766e")}>Importar Excel de tarifas</button>
      </div>

      {verSinTarifa && <CupsSinTarifa periodo={periodo} onCrear={c => { setInicial(c); setNueva(true); }} />}

      {(sinMedico.length > 0 || medicoF !== "Todos") && (
        <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginBottom: 6 }}>MÉDICO DE ZEUS PARA CADA NOMBRE DEL EXCEL</div>
          {(medicoF !== "Todos" ? encabezados.filter(e => e.encabezado === medicoF) : sinMedico).map(e => (
            <div key={e.encabezado} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4, fontSize: 13 }}>
              <span style={{ minWidth: 220 }}><b>{e.encabezado}</b> <span style={{ color: "#94a3b8" }}>({e.area})</span></span>
              <select value={e.cod ?? ""} onChange={ev => asignar(e.encabezado, ev.target.value)} style={{ ...selectStyle, maxWidth: 360 }}>
                <option value="">— Sin asignar —</option>
                {medicosZeus.map(m => <option key={m.codigo} value={m.codigo}>{m.nombre} · {m.especialidad}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      <div style={tablaWrap}>
        <table style={tabla}>
          <thead><tr style={thRow}>{["Médico", "CUPS", "Grupo", "Tarifa", "Excel", ""].map(t => <th key={t} style={th}>{t}</th>)}</tr></thead>
          <tbody>
            {lista.map(t => (
              <tr key={t.id} style={{ borderBottom: "1px solid #f1f5f9", opacity: t.activo ? 1 : 0.45 }}>
                <td style={td}><div style={{ fontWeight: 600 }}>{t.medico}</div><div style={{ fontSize: 11, color: "#94a3b8" }}>{t.area}</div></td>
                <td style={{ ...td, maxWidth: 360 }}><b>{t.cups}</b> {t.descripcion}</td>
                <td style={td}>{GRUPO_TEXTO[t.grupo]}{t.solo_contrato && <div style={{ fontSize: 11, color: "#b45309" }}>Solo {t.solo_contrato}</div>}</td>
                <td style={{ ...td, fontWeight: 600 }}>{t.texto}</td>
                <td style={{ ...td, fontSize: 11, color: "#94a3b8", maxWidth: 160 }}>{t.texto_original}</td>
                <td style={td}><button style={btnSmall("#7c3aed")} onClick={() => setEditando(t)}>Editar</button></td>
              </tr>
            ))}
            {!lista.length && <tr><td colSpan={6} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>
              {tarifas.length ? "Sin tarifas con estos filtros" : "Aún no hay tarifas: importe el Excel 'Cups Neuro - Honorarios médicos'"}
            </td></tr>}
          </tbody>
        </table>
      </div>

      {(editando || nueva) && (
        <EditarTarifa tarifa={editando} medicos={medicosZeus} inicial={inicial}
          onCerrar={() => { setEditando(null); setNueva(false); setInicial(null); }}
          onGuardado={() => { setEditando(null); setNueva(false); setInicial(null); cargar(); }} />
      )}
    </>
  );
}

function EditarTarifa({ tarifa, medicos, onCerrar, onGuardado, inicial }: {
  tarifa: Tarifa | null; medicos: MedicoZeus[]; onCerrar: () => void; onGuardado: () => void;
  inicial?: Partial<Tarifa> | null;
}) {
  const [f, setF] = useState({
    cod_medico: tarifa?.cod_medico != null ? String(tarifa.cod_medico) : (inicial?.cod_medico != null ? String(inicial.cod_medico) : ""),
    cups: tarifa?.cups || inicial?.cups || "",
    descripcion: tarifa?.descripcion || inicial?.descripcion || "", grupo: tarifa?.grupo || "TODOS", tipo: tarifa?.tipo || "FIJO",
    valor: tarifa?.valor != null ? String(tarifa.valor) : "", porcentaje: tarifa?.porcentaje != null ? String(tarifa.porcentaje) : "",
    max_puntos: tarifa?.max_puntos != null ? String(tarifa.max_puntos) : "", escalas: tarifa?.escalas || "",
    por_unidad: tarifa?.por_unidad || false, solo_contrato: tarifa?.solo_contrato || "", activo: tarifa?.activo ?? true,
  });
  const [error, setError] = useState("");
  const set = (k: string, v: any) => setF(prev => ({ ...prev, [k]: v }));
  const guardar = async () => {
    try {
      if (tarifa) await axios.post(`${API}/tarifas/${tarifa.id}/`, f, auth());
      else await axios.post(`${API}/tarifas/nueva/`, f, auth());
      onGuardado();
    } catch (e) {
      setError(errorDe(e, "No se pudo guardar"));
    }
  };
  return (
    <Modal titulo={tarifa ? `${tarifa.cups} · ${tarifa.medico}` : "Nueva tarifa"} onCerrar={onCerrar}>
      {error && <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} />}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        {!tarifa && <>
          <Filtro etiqueta="Médico" flex="1">
            <select value={f.cod_medico} onChange={e => set("cod_medico", e.target.value)} style={selectStyle}>
              <option value="">Seleccione…</option>
              {medicos.map(m => <option key={m.codigo} value={m.codigo}>{m.nombre}</option>)}
            </select>
          </Filtro>
          <Filtro etiqueta="CUPS" flex="1"><input value={f.cups} onChange={e => set("cups", e.target.value)} style={inputStyle} /></Filtro>
          <div style={{ gridColumn: "1 / 3" }}>
            <Filtro etiqueta="Descripción" flex="1"><input value={f.descripcion} onChange={e => set("descripcion", e.target.value)} style={{ ...inputStyle, width: "100%" }} /></Filtro>
          </div>
        </>}
        <Filtro etiqueta="Grupo de entidades" flex="1">
          <select value={f.grupo} onChange={e => set("grupo", e.target.value)} style={selectStyle}>
            {Object.entries(GRUPO_TEXTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Filtro>
        <Filtro etiqueta="Tipo" flex="1">
          <select value={f.tipo} onChange={e => set("tipo", e.target.value)} style={selectStyle}>
            {Object.entries(TIPO_TARIFA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Filtro>
        {(f.tipo === "FIJO" || f.tipo === "POR_PUNTO") && (
          <Filtro etiqueta={f.tipo === "POR_PUNTO" ? "Valor por punto" : "Valor"} flex="1">
            <input value={f.valor} onChange={e => set("valor", e.target.value.replace(/[^\d]/g, ""))} style={inputStyle} />
          </Filtro>
        )}
        {f.tipo === "PORCENTAJE" && (
          <Filtro etiqueta="Porcentaje del valor facturado" flex="1">
            <input value={f.porcentaje} onChange={e => set("porcentaje", e.target.value.replace(/[^\d.]/g, ""))} style={inputStyle} />
          </Filtro>
        )}
        {f.tipo === "POR_PUNTO" && (
          <Filtro etiqueta="Máximo de puntos (opcional)" flex="1">
            <input value={f.max_puntos} onChange={e => set("max_puntos", e.target.value.replace(/[^\d]/g, ""))} style={inputStyle} />
          </Filtro>
        )}
        {f.tipo === "ESCALONADO" && (
          <Filtro etiqueta="Valores para 1, 2, 3… procedimientos (separados por coma)" flex="1">
            <input value={f.escalas} onChange={e => set("escalas", e.target.value.replace(/[^\d,]/g, ""))} style={inputStyle} />
          </Filtro>
        )}
        <Filtro etiqueta="Solo para el contrato (opcional)" flex="1">
          <input value={f.solo_contrato} onChange={e => set("solo_contrato", e.target.value)} placeholder="ej. IPS CONSULTORIO" style={inputStyle} />
        </Filtro>
      </div>
      {f.tipo === "FIJO" && (
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginTop: 12 }}>
          <input type="checkbox" checked={f.por_unidad} onChange={e => set("por_unidad", e.target.checked)} />
          Multiplicar por la cantidad (cada nervio, cada extremidad, cada punto)
        </label>
      )}
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginTop: 8 }}>
        <input type="checkbox" checked={f.activo} onChange={e => set("activo", e.target.checked)} /> Tarifa activa
      </label>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
        <button onClick={onCerrar} style={btnStyle("#94a3b8")}>Cancelar</button>
        <button onClick={guardar} style={btnStyle("#6d28d9")}>Guardar</button>
      </div>
    </Modal>
  );
}

// ── CUPS sin tarifa ─────────────────────────────────────────────────────────

interface CupsSinTarifaFila {
  cod_medico: number; medico: string; cups: string; descripcion: string; lineas: number; facturado: number;
  contratos: string[]; motivo: string;
}

function CupsSinTarifa({ periodo, onCrear }: { periodo: string; onCrear: (t: Partial<Tarifa>) => void }) {
  const [filas, setFilas] = useState<CupsSinTarifaFila[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setFilas(null);
    axios.get(`${API}/sin-tarifa/`, { ...auth(), params: { periodo } })
      .then(({ data }) => setFilas(data.cups))
      .catch(e => setError(errorDe(e, "No se pudieron consultar los CUPS sin tarifa")));
  }, [periodo]);
  if (error) return <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} />;
  if (!filas) return <Cargando />;
  return (
    <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 10, padding: 12, marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "#9a3412", marginBottom: 8 }}>
        CUPS facturados en {nombreMes(periodo)} sin tarifa del médico ({filas.length}) · el honorario de esas líneas queda en $0
      </div>
      <div style={tablaWrap}>
        <table style={tabla}>
          <thead><tr style={thRow}>{["Médico", "CUPS", "Líneas", "Facturado", "Contratos", "Motivo", ""].map(t => <th key={t} style={th}>{t}</th>)}</tr></thead>
          <tbody>
            {filas.map(f => (
              <tr key={`${f.cod_medico}-${f.cups}`} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={{ ...td, fontWeight: 600 }}>{f.medico}</td>
                <td style={{ ...td, maxWidth: 360 }}><b>{f.cups}</b> {f.descripcion}</td>
                <td style={tdNum}>{f.lineas}</td>
                <td style={tdNum}>{fmt(f.facturado)}</td>
                <td style={{ ...td, fontSize: 11, color: "#64748b", maxWidth: 220 }}>{f.contratos.join(", ")}</td>
                <td style={{ ...td, fontSize: 12, color: "#9a3412" }}>{f.motivo}</td>
                <td style={td}><button style={btnSmall("#6d28d9")} onClick={() => onCrear({ cod_medico: f.cod_medico, cups: f.cups, descripcion: f.descripcion })}>Crear tarifa</button></td>
              </tr>
            ))}
            {!filas.length && <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>Todos los CUPS del mes tienen tarifa</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Sin facturar en SIESA ───────────────────────────────────────────────────

interface SinFacturarFila {
  sis_deta_id: number; estudio: number; fecha: string | null; entidad: string; cups: string; descripcion: string;
  paciente: string; tipo_id: string; documento: string; cantidad: number; valor: number; medico: string;
}

function SinFacturar({ periodo }: { periodo: string }) {
  const [filas, setFilas] = useState<SinFacturarFila[] | null>(null);
  const [error, setError] = useState("");
  const [entidadF, setEntidadF] = useState("Todas");
  const [buscar, setBuscar] = useState("");
  useEffect(() => {
    setFilas(null); setError("");
    axios.get(`${API}/sin-facturar/`, { ...auth(), params: { periodo } })
      .then(({ data }) => setFilas(data.filas))
      .catch(e => setError(errorDe(e, "No se pudieron consultar los servicios sin factura")));
  }, [periodo]);
  const exportar = async () => {
    try {
      const resp = await axios.get(`${API}/sin-facturar/`, { ...auth(), params: { periodo, exportar: 1 }, responseType: "blob" });
      const url = URL.createObjectURL(resp.data);
      const a = document.createElement("a");
      a.href = url; a.download = `Sin_facturar_SIESA_${periodo}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("No se pudo generar el Excel");
    }
  };
  if (error) return <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} />;
  if (!filas) return <Cargando />;
  const porEntidad = new Map<string, { n: number; valor: number }>();
  filas.forEach(f => {
    const e = porEntidad.get(f.entidad) || { n: 0, valor: 0 };
    e.n += 1; e.valor += f.valor; porEntidad.set(f.entidad, e);
  });
  const entidades = Array.from(porEntidad.entries()).sort((a, b) => b[1].n - a[1].n);
  const lista = filas.filter(f => (entidadF === "Todas" || f.entidad === entidadF) &&
    (!buscar || `${f.paciente} ${f.documento} ${f.cups} ${f.descripcion} ${f.estudio} ${f.medico}`.toLowerCase().includes(buscar.toLowerCase())));
  const total = lista.reduce((s, f) => s + f.valor, 0);
  return (
    <>
      <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Kpi valor={lista.length.toLocaleString("es-CO")} texto="Servicios sin factura" fondo="#fee2e2" color="#991b1b" />
        <Kpi valor={fmt(total)} texto="Valor sin facturar" fondo="#fef3c7" color="#92400e" />
        <Kpi valor={String(entidades.length)} texto="Entidades" fondo="#f8fafc" color="#1e293b" />
        <div style={{ flex: 1 }} />
        <Filtro etiqueta="Entidad">
          <select value={entidadF} onChange={e => setEntidadF(e.target.value)} style={selectStyle}>
            <option value="Todas">Todas</option>
            {entidades.map(([e, v]) => <option key={e} value={e}>{e} ({v.n})</option>)}
          </select>
        </Filtro>
        <Filtro etiqueta="Buscar">
          <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Paciente, CUPS, estudio, médico" style={inputStyle} />
        </Filtro>
        <button onClick={exportar} style={btnStyle("#0f766e")}>Exportar Excel</button>
      </div>
      <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 10px" }}>
        Servicios de {nombreMes(periodo)} que no tienen número de factura en SIESA, por entidad, procedimiento y fecha.
        El Excel trae además un resumen por entidad y procedimiento.
      </p>
      <div style={tablaWrap}>
        <table style={tabla}>
          <thead><tr style={thRow}>{["Entidad", "Procedimiento", "Fecha", "Paciente", "Médico", "Cant.", "Valor"].map(t => <th key={t} style={th}>{t}</th>)}</tr></thead>
          <tbody>
            {lista.slice(0, 500).map(f => (
              <tr key={f.sis_deta_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={{ ...td, fontSize: 12 }}>{f.entidad}</td>
                <td style={{ ...td, maxWidth: 320 }}><b>{f.cups}</b> {f.descripcion}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{fecha(f.fecha)}<div style={{ fontSize: 11, color: "#94a3b8" }}>Est. {f.estudio}</div></td>
                <td style={td}><div style={{ fontWeight: 600 }}>{f.paciente}</div><div style={{ fontSize: 11, color: "#64748b" }}>{f.tipo_id} {f.documento}</div></td>
                <td style={{ ...td, fontSize: 12 }}>{f.medico}</td>
                <td style={tdNum}>{f.cantidad}</td>
                <td style={tdNum}>{fmt(f.valor)}</td>
              </tr>
            ))}
            {lista.length > 500 && <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#64748b" }}>Se muestran 500 de {lista.length}: use los filtros o el Excel para ver todo</td></tr>}
            {!lista.length && <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>Todo lo del mes tiene factura en SIESA</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Indicadores ─────────────────────────────────────────────────────────────

interface IndicadoresDatos {
  desde: string; hasta: string; cierres: number;
  medicos: { cod_medico: number; medico: string; especialidad: string; lineas: number; ok: number; glosas: number;
    glosado: number; pagado: number; calculado: number; pct_glosas: number }[];
  meses: { periodo: string; pagado: number; glosado: number; glosas: number; lineas: number }[];
  motivos: { motivo: string; glosas: number; glosado: number }[];
  cups: { cups: string; descripcion: string; glosas: number; glosado: number }[];
}

function Indicadores() {
  const hasta0 = mesAnterior();
  const [desde, setDesde] = useState(() => {
    const [a, m] = hasta0.split("-").map(Number);
    const d = new Date(a, m - 6, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [hasta, setHasta] = useState(hasta0);
  const [datos, setDatos] = useState<IndicadoresDatos | null>(null);
  const [orden, setOrden] = useState<"pagado" | "glosado" | "glosas" | "pct_glosas">("pagado");
  const [error, setError] = useState("");
  useEffect(() => {
    setDatos(null); setError("");
    axios.get(`${API}/indicadores/`, { ...auth(), params: { desde, hasta } })
      .then(({ data }) => setDatos(data))
      .catch(e => setError(errorDe(e, "No se pudieron cargar los indicadores")));
  }, [desde, hasta]);
  const filtros = (
    <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 16 }}>
      <Filtro etiqueta="Desde" flex="0 1 180px"><input type="month" value={desde} onChange={e => setDesde(e.target.value)} style={inputStyle} /></Filtro>
      <Filtro etiqueta="Hasta" flex="0 1 180px"><input type="month" value={hasta} onChange={e => setHasta(e.target.value)} style={inputStyle} /></Filtro>
    </div>
  );
  if (error) return <>{filtros}<Mensaje color="#991b1b" fondo="#fee2e2" texto={error} /></>;
  if (!datos) return <>{filtros}<Cargando /></>;
  const pagado = datos.medicos.reduce((s, m) => s + m.pagado, 0);
  const glosado = datos.medicos.reduce((s, m) => s + m.glosado, 0);
  const lineas = datos.medicos.reduce((s, m) => s + m.lineas, 0);
  const glosas = datos.medicos.reduce((s, m) => s + m.glosas, 0);
  const medicos = [...datos.medicos].sort((a, b) => b[orden] - a[orden]);
  const maxOrden = Math.max(1, ...medicos.map(m => m[orden]));
  const maxMes = Math.max(1, ...datos.meses.map(m => m.pagado + m.glosado));
  const valorOrden = (m: IndicadoresDatos["medicos"][number]) =>
    orden === "glosas" ? String(m.glosas) : orden === "pct_glosas" ? `${m.pct_glosas}%` : fmt(m[orden]);
  return (
    <>
      {filtros}
      <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <Kpi valor={fmt(pagado)} texto="Honorarios pagados" fondo="#ede9fe" color="#5b21b6" />
        <Kpi valor={fmt(glosado)} texto="Valor glosado" fondo="#fee2e2" color="#991b1b" />
        <Kpi valor={`${glosas.toLocaleString("es-CO")} / ${lineas.toLocaleString("es-CO")}`} texto="Líneas glosadas / auditadas" fondo="#fef3c7" color="#92400e" />
        <Kpi valor={lineas ? `${(100 * glosas / lineas).toFixed(1)}%` : "—"} texto="% de glosa" fondo="#f8fafc" color="#1e293b" />
        <Kpi valor={String(datos.cierres)} texto="Auditorías cerradas" fondo="#dcfce7" color="#166534" />
      </div>
      {!lineas && <Mensaje color="#475569" fondo="#f1f5f9" texto="Aún no hay líneas auditadas en este rango. Los indicadores se llenan a medida que se marcan OK y glosas." />}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 16 }}>
        <Tarjeta titulo="Médicos">
          <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
            {([["pagado", "Más se les paga"], ["glosado", "Más valor glosado"], ["glosas", "Más glosas"], ["pct_glosas", "Mayor % de glosa"]] as const).map(([k, t]) => (
              <button key={k} onClick={() => setOrden(k)} style={{ ...btnSmall(orden === k ? "#6d28d9" : "#cbd5e1"), color: orden === k ? "#fff" : "#334155" }}>{t}</button>
            ))}
          </div>
          {medicos.slice(0, 15).map(m => (
            <div key={m.cod_medico} style={{ marginBottom: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <span style={{ fontWeight: 600, color: "#1e293b" }}>{m.medico}</span>
                <span style={{ fontWeight: 700 }}>{valorOrden(m)}</span>
              </div>
              <div style={{ background: "#f1f5f9", borderRadius: 4, height: 7, marginTop: 3 }}>
                <div style={{ width: `${(100 * m[orden]) / maxOrden}%`, height: 7, borderRadius: 4, background: orden === "pagado" ? "#7c3aed" : "#dc2626" }} />
              </div>
              <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>
                {m.lineas} líneas · {m.glosas} glosas ({m.pct_glosas}%) · pagado {fmt(m.pagado)} · glosado {fmt(m.glosado)}
              </div>
            </div>
          ))}
        </Tarjeta>

        <Tarjeta titulo="Por mes">
          {datos.meses.map(m => (
            <div key={m.periodo} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <span style={{ fontWeight: 600, textTransform: "capitalize" }}>{nombreMes(m.periodo)}</span>
                <span>{fmt(m.pagado)} <span style={{ color: "#dc2626" }}>· glosa {fmt(m.glosado)}</span></span>
              </div>
              <div style={{ display: "flex", height: 8, marginTop: 3, borderRadius: 4, overflow: "hidden", background: "#f1f5f9" }}>
                <div style={{ width: `${(100 * m.pagado) / maxMes}%`, background: "#7c3aed" }} />
                <div style={{ width: `${(100 * m.glosado) / maxMes}%`, background: "#dc2626" }} />
              </div>
              <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>{m.lineas} líneas auditadas · {m.glosas} glosas</div>
            </div>
          ))}
          {!datos.meses.length && <div style={{ color: "#94a3b8", fontSize: 13 }}>Sin datos</div>}
        </Tarjeta>

        <Tarjeta titulo="Motivos de glosa más frecuentes">
          <TablaSimple filas={datos.motivos.map(m => [m.motivo, String(m.glosas), fmt(m.glosado)])} columnas={["Motivo", "Glosas", "Valor"]} />
        </Tarjeta>

        <Tarjeta titulo="CUPS más glosados">
          <TablaSimple filas={datos.cups.map(c => [`${c.cups} ${c.descripcion}`, String(c.glosas), fmt(c.glosado)])} columnas={["CUPS", "Glosas", "Valor"]} />
        </Tarjeta>
      </div>
    </>
  );
}

// ── Errores del médico en los resultados ────────────────────────────────────

interface ErrorResultado {
  id: number; admision: number; categoria: string; categoria_texto: string; descripcion: string;
  estado: "PENDIENTE" | "CORREGIDO" | "ACEPTADO"; fecha_hallazgo: string; fecha: string | null;
  paciente: string; documento: string; contrato: string; cod_medicos: number[]; medico: string; servicios: string;
}
interface ErroresDatos {
  periodo: string;
  medicos: { cod_medico: number; medico: string; especialidad: string; errores: number; pendientes: number;
    admisiones: number; admisiones_error: number; pct: number; por_categoria: Record<string, number> }[];
  errores: ErrorResultado[];
  categorias: { clave: string; texto: string }[];
}
// Colores fijos por categoría (orden categórico validado; el color sigue a la categoría, no al puesto)
const COLOR_ERROR: Record<string, string> = {
  ESTUDIO: "#2a78d6", NOMBRE: "#eb6834", LATERALIDAD: "#1baf7a", DATOS: "#eda100", OTRO: "#e87ba4",
  CANTIDAD: "#7c5cd6", SIN_RESULTADO: "#64748b",
};
const ESTADO_ERROR: Record<string, { texto: string; color: [string, string] }> = {
  PENDIENTE: { texto: "Pendiente", color: ["#fee2e2", "#991b1b"] },
  CORREGIDO: { texto: "Corregido", color: ["#dcfce7", "#166534"] },
  ACEPTADO:  { texto: "Aceptado",  color: ["#f1f5f9", "#475569"] },
};

function ErroresResultados({ periodo }: { periodo: string }) {
  const [datos, setDatos] = useState<ErroresDatos | null>(null);
  const [error, setError] = useState("");
  const [medicoF, setMedicoF] = useState("Todos");
  const [categoriaF, setCategoriaF] = useState("Todas");
  const [estadoF, setEstadoF] = useState("Todos");
  const [buscar, setBuscar] = useState("");
  const [verTabla, setVerTabla] = useState(false);
  const [hover, setHover] = useState<{ medico: string; cat: string; n: number; x: number; y: number } | null>(null);
  useEffect(() => {
    setDatos(null); setError(""); setMedicoF("Todos");
    axios.get(`${API}/errores-resultados/`, { ...auth(), params: { periodo } })
      .then(({ data }) => setDatos(data))
      .catch(e => setError(errorDe(e, "No se pudieron consultar los errores en los resultados")));
  }, [periodo]);
  const filas = useMemo(() => {
    if (!datos) return [];
    const q = buscar.trim().toLowerCase();
    return datos.errores.filter(e =>
      (medicoF === "Todos" || e.cod_medicos.includes(Number(medicoF))) &&
      (categoriaF === "Todas" || e.categoria === categoriaF) &&
      (estadoF === "Todos" || e.estado === estadoF) &&
      (!q || `${e.admision} ${e.paciente} ${e.documento} ${e.descripcion} ${e.servicios}`.toLowerCase().includes(q)));
  }, [datos, medicoF, categoriaF, estadoF, buscar]);
  if (error) return <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} />;
  if (!datos) return <Cargando />;

  const total = datos.errores.length;
  const pendientes = datos.errores.filter(e => e.estado === "PENDIENTE").length;
  const admisionesError = new Set(datos.errores.map(e => e.admision)).size;
  const cats = datos.categorias.filter(c => datos.errores.some(e => e.categoria === c.clave));
  const textoCat = (c: string) => datos.categorias.find(x => x.clave === c)?.texto || c;
  const maxMedico = Math.max(1, ...datos.medicos.map(m => m.errores));
  const porCategoria = cats.map(c => ({ ...c, n: datos.errores.filter(e => e.categoria === c.clave).length }));

  return (
    <>
      <div style={{ fontSize: 13, color: "#475569", marginBottom: 12 }}>
        Errores en los resultados de las admisiones de {nombreMes(periodo)}: lo que escribió el médico (revisión de
        resultados), resultados sin cargar en GE (no aplica a consultas, sedación ni particulares) y electrodiagnóstico
        cuyo resultado trae menos nervios o extremidades que lo facturado. Cuentan también los ya corregidos. No incluye
        documentos de otro paciente (error de cargue) ni datos que estaban mal en Zeus.
      </div>
      <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <Kpi valor={total.toLocaleString("es-CO")} texto="Errores en resultados" fondo="#fee2e2" color="#991b1b" />
        <Kpi valor={admisionesError.toLocaleString("es-CO")} texto="Admisiones con error" fondo="#fef3c7" color="#92400e" />
        <Kpi valor={String(datos.medicos.length)} texto="Médicos con errores" fondo="#ede9fe" color="#5b21b6" />
        <Kpi valor={pendientes.toLocaleString("es-CO")} texto="Sin corregir" fondo="#f8fafc" color="#1e293b" />
      </div>

      {!total && <Mensaje color="#475569" fondo="#f1f5f9" texto={`Sin errores del médico en los resultados de ${nombreMes(periodo)}.`} />}

      {total > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 16, marginBottom: 16 }}>
          <Tarjeta titulo="Errores por médico">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                {cats.map(c => (
                  <span key={c.clave} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, color: "#475569" }}>
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: COLOR_ERROR[c.clave] || "#94a3b8" }} />{c.texto}
                  </span>
                ))}
              </div>
              <button onClick={() => setVerTabla(!verTabla)} style={{ ...btnSmall("#cbd5e1"), color: "#334155" }}>
                {verTabla ? "Ver gráfica" : "Ver tabla"}
              </button>
            </div>
            {verTabla ? (
              <TablaSimple columnas={["Médico", "Errores", "Admisiones", "%", ...cats.map(c => c.texto)]}
                filas={datos.medicos.map(m => [m.medico, String(m.errores), `${m.admisiones_error} de ${m.admisiones}`, `${m.pct}%`,
                  ...cats.map(c => String(m.por_categoria[c.clave] || 0))])} />
            ) : datos.medicos.map(m => (
              <div key={m.cod_medico} style={{ marginBottom: 9, cursor: "pointer" }}
                onClick={() => setMedicoF(medicoF === String(m.cod_medico) ? "Todos" : String(m.cod_medico))}
                title="Filtrar el detalle por este médico">
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, gap: 8 }}>
                  <span style={{ fontWeight: 600, color: medicoF === String(m.cod_medico) ? "#6d28d9" : "#1e293b" }}>{m.medico}</span>
                  <span style={{ whiteSpace: "nowrap" }}>
                    <b>{m.errores}</b>
                    <span style={{ color: "#64748b" }}> · {m.pct}% de {m.admisiones} admisiones</span>
                  </span>
                </div>
                <div style={{ display: "flex", gap: 2, height: 10, marginTop: 3, width: `${(100 * m.errores) / maxMedico}%`, minWidth: 6 }}>
                  {cats.filter(c => m.por_categoria[c.clave]).map((c, i, arr) => (
                    <div key={c.clave}
                      onMouseMove={ev => setHover({ medico: m.medico, cat: c.texto, n: m.por_categoria[c.clave], x: ev.clientX, y: ev.clientY })}
                      onMouseLeave={() => setHover(null)}
                      style={{ flex: m.por_categoria[c.clave], background: COLOR_ERROR[c.clave] || "#94a3b8",
                        borderRadius: `${i === 0 ? 4 : 0}px ${i === arr.length - 1 ? 4 : 0}px ${i === arr.length - 1 ? 4 : 0}px ${i === 0 ? 4 : 0}px` }} />
                  ))}
                </div>
              </div>
            ))}
          </Tarjeta>

          <Tarjeta titulo="Tipo de error">
            {porCategoria.sort((a, b) => b.n - a.n).map(c => (
              <div key={c.clave} style={{ marginBottom: 10, cursor: "pointer" }}
                onClick={() => setCategoriaF(categoriaF === c.clave ? "Todas" : c.clave)} title="Filtrar el detalle por este tipo">
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                  <span style={{ fontWeight: 600, color: categoriaF === c.clave ? "#6d28d9" : "#1e293b" }}>{c.texto}</span>
                  <span><b>{c.n}</b> <span style={{ color: "#64748b" }}>({((100 * c.n) / total).toFixed(0)}%)</span></span>
                </div>
                <div style={{ background: "#f1f5f9", borderRadius: 4, height: 8, marginTop: 3 }}>
                  <div style={{ width: `${(100 * c.n) / total}%`, height: 8, borderRadius: 4, background: COLOR_ERROR[c.clave] || "#94a3b8" }} />
                </div>
              </div>
            ))}
          </Tarjeta>
        </div>
      )}

      {hover && (
        <div style={{ position: "fixed", left: hover.x + 12, top: hover.y + 12, zIndex: 1400, background: "#1e293b", color: "#fff",
          borderRadius: 6, padding: "6px 10px", fontSize: 12, pointerEvents: "none", boxShadow: "0 4px 12px rgba(0,0,0,0.2)" }}>
          <div style={{ fontWeight: 700 }}>{hover.medico}</div>
          <div>{hover.cat}: {hover.n}</div>
        </div>
      )}

      {total > 0 && (
        <>
          <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 12 }}>
            <Filtro etiqueta="Médico">
              <select value={medicoF} onChange={e => setMedicoF(e.target.value)} style={selectStyle}>
                <option value="Todos">Todos</option>
                {datos.medicos.map(m => <option key={m.cod_medico} value={m.cod_medico}>{m.medico} ({m.errores})</option>)}
              </select>
            </Filtro>
            <Filtro etiqueta="Tipo de error">
              <select value={categoriaF} onChange={e => setCategoriaF(e.target.value)} style={selectStyle}>
                <option value="Todas">Todos</option>
                {cats.map(c => <option key={c.clave} value={c.clave}>{c.texto}</option>)}
              </select>
            </Filtro>
            <Filtro etiqueta="Estado" flex="0 1 160px">
              <select value={estadoF} onChange={e => setEstadoF(e.target.value)} style={selectStyle}>
                <option value="Todos">Todos</option>
                {Object.entries(ESTADO_ERROR).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
              </select>
            </Filtro>
            <Filtro etiqueta="Buscar">
              <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Admisión, paciente o texto" style={inputStyle} />
            </Filtro>
            <span style={{ fontSize: 12, color: "#64748b", marginLeft: "auto" }}>{filas.length} de {total}</span>
          </div>
          <div style={tablaWrap}>
            <table style={tabla}>
              <thead>
                <tr style={thRow}>
                  {["Admisión", "Fecha", "Paciente", "Médico", "Servicio", "Tipo de error", "Detalle", "Estado"].map(c => <th key={c} style={th}>{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {filas.map(e => (
                  <tr key={`${e.admision}-${e.categoria}`} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ ...td, fontWeight: 600 }}>{e.admision}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fecha(e.fecha)}</td>
                    <td style={td}>
                      <div>{e.paciente}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>{e.documento}</div>
                    </td>
                    <td style={{ ...td, fontSize: 12 }}>{e.medico}</td>
                    <td style={{ ...td, fontSize: 12, maxWidth: 220 }}>{e.servicios}</td>
                    <td style={td}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, whiteSpace: "nowrap" }}>
                        <span style={{ width: 9, height: 9, borderRadius: 2, background: COLOR_ERROR[e.categoria] || "#94a3b8" }} />
                        {textoCat(e.categoria)}
                      </span>
                    </td>
                    <td style={{ ...td, fontSize: 12, maxWidth: 380 }}>{e.descripcion}</td>
                    <td style={td}><Chip texto={ESTADO_ERROR[e.estado]?.texto || e.estado} color={ESTADO_ERROR[e.estado]?.color || ["#f1f5f9", "#475569"]} /></td>
                  </tr>
                ))}
                {!filas.length && <tr><td colSpan={8} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>Sin errores con estos filtros</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function Tarjeta({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div style={{ background: "#fff", borderRadius: 10, padding: 14, boxShadow: "0 1px 3px rgba(0,0,0,0.07)", minWidth: 0 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#64748b", textTransform: "uppercase", marginBottom: 10 }}>{titulo}</div>
      {children}
    </div>
  );
}

function TablaSimple({ filas, columnas }: { filas: string[][]; columnas: string[] }) {
  if (!filas.length) return <div style={{ color: "#94a3b8", fontSize: 13 }}>Sin glosas en el rango</div>;
  return (
    <table style={tabla}>
      <thead><tr style={thRow}>{columnas.map(c => <th key={c} style={th}>{c}</th>)}</tr></thead>
      <tbody>
        {filas.map((f, i) => (
          <tr key={i} style={{ borderBottom: "1px solid #f1f5f9" }}>
            {f.map((v, j) => <td key={j} style={j === 0 ? { ...td, fontSize: 12 } : tdNum}>{v}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── piezas comunes ──────────────────────────────────────────────────────────

function Modal({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: React.ReactNode }) {
  return (
    <div onClick={onCerrar} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 1300, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: "#fff", borderRadius: 12, padding: 20, width: "100%", maxWidth: 560, maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: "#1e293b" }}>{titulo}</div>
          <button onClick={onCerrar} style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer", color: "#94a3b8" }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Kpi({ valor, texto, fondo, color }: { valor: string; texto: string; fondo: string; color: string }) {
  return (
    <div style={{ background: fondo, borderRadius: 10, padding: "10px 18px", minWidth: 130, textAlign: "center", boxShadow: "0 1px 3px rgba(0,0,0,0.07)" }}>
      <div style={{ fontSize: 20, fontWeight: 700, color }}>{valor}</div>
      <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{texto}</div>
    </div>
  );
}

function Chip({ texto, color }: { texto: string; color: [string, string] }) {
  return (
    <span style={{ display: "inline-block", background: color[0], color: color[1], borderRadius: 999, padding: "2px 8px", fontSize: 11, fontWeight: 600, lineHeight: 1.5 }}>
      {texto}
    </span>
  );
}

function Mensaje({ texto, color, fondo, onCerrar }: { texto: string; color: string; fondo: string; onCerrar?: () => void }) {
  return (
    <div style={{ background: fondo, color, borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 13, display: "flex", gap: 12, alignItems: "center" }}>
      <span style={{ flex: 1 }}>{texto}</span>
      {onCerrar && <button onClick={onCerrar} style={{ border: "none", background: "transparent", color, cursor: "pointer", fontSize: 16 }}>×</button>}
    </div>
  );
}

function Cargando() {
  return <div style={{ padding: 40, textAlign: "center", color: "#64748b" }}>Cargando…</div>;
}

function Filtro({ etiqueta, flex = "0 1 240px", children }: { etiqueta: string; flex?: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3, flex, minWidth: 140 }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>{etiqueta}</span>
      {children}
    </div>
  );
}

const tablaWrap: React.CSSProperties = { overflowX: "auto", background: "#fff", borderRadius: 10, boxShadow: "0 1px 3px rgba(0,0,0,0.07)" };
const tabla: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const thRow: React.CSSProperties = { background: "#f8fafc", borderBottom: "1px solid #e2e8f0" };
const th: React.CSSProperties = { padding: "10px 12px", textAlign: "left", fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "10px 12px", verticalAlign: "top" };
const tdNum: React.CSSProperties = { ...td, textAlign: "right", whiteSpace: "nowrap" };
const selectStyle: React.CSSProperties = {
  padding: "7px 10px", border: "1px solid #c4b5fd", borderRadius: 7, fontSize: 13, outline: "none", background: "#fff", width: "100%", maxWidth: 320,
};
const inputStyle: React.CSSProperties = {
  padding: "7px 10px", border: "1px solid #c4b5fd", borderRadius: 7, fontSize: 13, outline: "none", background: "#fff", boxSizing: "border-box",
};
const btnStyle = (color: string): React.CSSProperties => ({
  padding: "7px 16px", background: color, color: "#fff", border: "none", borderRadius: 7, cursor: "pointer", fontWeight: 600, fontSize: 13,
});
const btnSmall = (color: string): React.CSSProperties => ({
  padding: "4px 10px", background: color, color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 600, fontSize: 11,
  marginRight: 4, marginBottom: 3,
});


// ── Médico del resultado ────────────────────────────────────────────────────
// Mes vencido: el médico al que se le paga cada línea debe ser el que firma el RESULTADO cargado en GE.

interface HallazgoResultado {
  clave: string; tipo: "MEDICO_RESULTADO" | "RESULTADO_SIN_MEDICO"; fecha: string | null; estudio: number;
  paciente: string; documento: string; cups: string; examen: string; medico_zeus: string;
  medico_pagado: string; cod_medico_pagado: number | null; medico_resultado: string;
  cod_medico_resultado: number | null; leido: string; decision: string; nota: string; validado_por: string;
  automatico?: boolean;
}
const TIPO_RESULTADO: Record<string, { texto: string; color: [string, string] }> = {
  MEDICO_RESULTADO:     { texto: "Médico diferente al del resultado", color: ["#fee2e2", "#991b1b"] },
  RESULTADO_SIN_MEDICO: { texto: "No se identificó el médico", color: ["#f1f5f9", "#475569"] },
};

function MedicoResultado({ periodo, onCambio }: { periodo: string; onCambio: () => void }) {
  const [datos, setDatos] = useState<{
    hallazgos: HallazgoResultado[]; leyendo: boolean;
    resultados: { admisiones: number; con_resultado: number; sin_leer: number };
  } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [tipoF, setTipoF] = useState("MEDICO_RESULTADO");
  const [estadoF, setEstadoF] = useState("Pendientes");
  const [medicoF, setMedicoF] = useState("Todos");
  const [buscar, setBuscar] = useState("");
  const [notas, setNotas] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const { data } = await axios.get(`${API}/resultados-medico/`, { ...auth(), params: { periodo } });
      setDatos(data);
    } catch (e) {
      setError(errorDe(e, "No se pudieron cargar los resultados"));
    } finally {
      setCargando(false);
    }
  }, [periodo]);
  useEffect(() => { cargar(); }, [cargar]);
  // Mientras se leen los PDFs, el avance se actualiza cada 20 segundos
  useEffect(() => {
    if (!datos?.leyendo) return;
    const t = setTimeout(cargar, 20000);
    return () => clearTimeout(t);
  }, [datos, cargar]);

  const leer = async () => {
    setError("");
    try {
      await axios.post(`${API}/resultados-medico/leer/`, { periodo }, auth());
      await cargar();
    } catch (e) {
      setError(errorDe(e, "No se pudo iniciar la lectura"));
    }
  };
  const resolver = async (h: HallazgoResultado, decision: string) => {
    try {
      await axios.post(`${API}/lumier/resolver/`, { periodo, clave: h.clave, decision, nota: notas[h.clave] ?? h.nota }, auth());
      await cargar(); onCambio();
    } catch (e) {
      setError(errorDe(e, "No se pudo guardar"));
    }
  };

  if (cargando && !datos) return <Cargando />;
  if (!datos) return error ? <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} /> : null;

  const r = datos.resultados;
  const medicos = Array.from(new Set(datos.hallazgos.map(h => h.medico_pagado).filter(Boolean))).sort();
  const q = buscar.trim().toUpperCase();
  const lista = datos.hallazgos.filter(h =>
    (tipoF === "Todos" || h.tipo === tipoF) &&
    (estadoF === "Todos" || (estadoF === "Pendientes" ? !h.decision : !!h.decision)) &&
    (medicoF === "Todos" || h.medico_pagado === medicoF) &&
    (!q || `${h.paciente} ${h.documento} ${h.cups} ${h.examen} ${h.estudio}`.toUpperCase().includes(q)));
  const conteo = (t: string) => datos.hallazgos.filter(h => h.tipo === t && !h.decision).length;
  const leidas = r.con_resultado - r.sin_leer;

  return (
    <>
      {error && <Mensaje color="#991b1b" fondo="#fee2e2" texto={error} onCerrar={() => setError("")} />}
      <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Kpi valor={String(r.admisiones)} texto="Admisiones del mes" fondo="#f8fafc" color="#1e293b" />
        <Kpi valor={`${leidas} / ${r.con_resultado}`} texto="Con resultado leído" fondo="#e0e7ff" color="#3730a3" />
        {Object.entries(TIPO_RESULTADO).map(([k, v]) => (
          <div key={k} onClick={() => setTipoF(tipoF === k ? "Todos" : k)} style={{ cursor: "pointer", outline: tipoF === k ? "2px solid #6d28d9" : "none", borderRadius: 10 }}>
            <Kpi valor={String(conteo(k))} texto={v.texto} fondo={v.color[0]} color={v.color[1]} />
          </div>
        ))}
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
          <button onClick={leer} disabled={datos.leyendo} style={{ ...btnStyle("#0f766e"), opacity: datos.leyendo ? 0.6 : 1 }}>
            {datos.leyendo ? "Leyendo resultados…" : "Leer resultados del mes"}
          </button>
          <span style={{ fontSize: 11, color: "#94a3b8" }}>
            {datos.leyendo ? "Se actualiza sola cada 20 s" : r.sin_leer ? `${r.sin_leer} admisiones con resultados sin leer` : "Todos los resultados leídos"}
          </span>
        </div>
      </div>
      <div style={{ display: "flex", gap: 12, marginBottom: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Filtro etiqueta="Buscar">
          <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Paciente, documento, CUPS, estudio" style={inputStyle} />
        </Filtro>
        <Filtro etiqueta="Médico a pagar">
          <select value={medicoF} onChange={e => setMedicoF(e.target.value)} style={selectStyle}>
            <option value="Todos">Todos</option>
            {medicos.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </Filtro>
        <Filtro etiqueta="Estado" flex="0 1 160px">
          <select value={estadoF} onChange={e => setEstadoF(e.target.value)} style={selectStyle}>
            {["Pendientes", "Validados", "Todos"].map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </Filtro>
      </div>
      <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 10px" }}>
        Se lee quién firma el resultado cargado en GE de cada admisión (del texto del PDF o, si está escaneado, con la IA) y se compara con el médico al que se le paga la línea.
        La sedación no se valida. Si lo firma otro médico, la línea pasa sola a la auditoría de quien firma (con la observación de a quién estaba agendada); "Dejar a Zeus" la devuelve.
      </p>
      <div style={tablaWrap}>
        <table style={tabla}>
          <thead>
            <tr style={thRow}>{["Tipo", "Fecha", "Paciente", "Servicio", "Se le paga a", "Firma el resultado", "Validación"].map(t => <th key={t} style={th}>{t}</th>)}</tr>
          </thead>
          <tbody>
            {lista.map(h => (
              <tr key={h.clave} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={td}><Chip texto={TIPO_RESULTADO[h.tipo]?.texto || h.tipo} color={TIPO_RESULTADO[h.tipo]?.color || ["#f1f5f9", "#475569"]} /></td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{fecha(h.fecha)}<div style={{ fontSize: 11, color: "#94a3b8" }}>Est. {h.estudio}</div></td>
                <td style={td}><div style={{ fontWeight: 600 }}>{h.paciente}</div><div style={{ fontSize: 11, color: "#64748b" }}>{h.documento}</div></td>
                <td style={{ ...td, maxWidth: 240, fontSize: 12 }}><b>{h.cups}</b> {h.examen}</td>
                <td style={{ ...td, fontSize: 12, color: "#1e40af" }}>{h.medico_pagado}</td>
                <td style={{ ...td, maxWidth: 240, fontSize: 12 }}>
                  <div style={{ color: "#0f766e", fontWeight: 600 }}>{h.medico_resultado || "—"}</div>
                  {h.leido && <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>Leído: {h.leido}</div>}
                </td>
                <td style={{ ...td, minWidth: 250 }}>
                  {h.decision ? (
                    <div>
                      <Chip texto={(DECISION_TEXTO[h.decision] || h.decision) + (h.automatico ? " (automático)" : "")} color={["#dcfce7", "#166534"]} />
                      {h.nota && <div style={{ fontSize: 11, color: "#475569", marginTop: 3 }}>{h.nota}</div>}
                      <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>{h.validado_por}
                        {h.automatico
                          ? <button style={{ ...btnSmall("#1e40af"), marginLeft: 6 }} onClick={() => resolver(h, "ZEUS")}>Dejar a Zeus</button>
                          : <button style={{ ...btnSmall("#94a3b8"), marginLeft: 6 }} onClick={() => resolver(h, "")}>Deshacer</button>}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <input value={notas[h.clave] ?? ""} onChange={e => setNotas({ ...notas, [h.clave]: e.target.value })}
                        placeholder="Nota (opcional)" style={{ ...inputStyle, width: "100%", marginBottom: 4, padding: "4px 8px", fontSize: 12 }} />
                      {h.tipo === "MEDICO_RESULTADO" ? <>
                        <button style={btnSmall("#1e40af")} onClick={() => resolver(h, "ZEUS")}>Dejar a Zeus</button>
                        {h.cod_medico_resultado && <button style={btnSmall("#0f766e")} onClick={() => resolver(h, "RESULTADO")}>Pagar al del resultado</button>}
                        <button style={btnSmall("#94a3b8")} onClick={() => resolver(h, "DESCARTADO")}>Descartar</button>
                      </> : <>
                        <button style={btnSmall("#16a34a")} onClick={() => resolver(h, "REVISADO")}>Revisado</button>
                        <button style={btnSmall("#94a3b8")} onClick={() => resolver(h, "DESCARTADO")}>Descartar</button>
                      </>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {!lista.length && <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#94a3b8" }}>
              {r.con_resultado && leidas === 0 ? "Aún no se han leído los resultados de este mes: use \"Leer resultados del mes\"" : "Sin hallazgos con estos filtros"}
            </td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
