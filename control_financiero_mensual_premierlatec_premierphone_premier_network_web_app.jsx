import React, { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Download, Upload, Plus, Trash2 } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, BarChart, Bar, PieChart, Pie, Cell, ResponsiveContainer } from "recharts";

// --- Types ---
type Company = "Premierlatec" | "Premierphone" | "PremierNetwork";
type EntryType = "Venta" | "Compra" | "Gasto";

type Entry = {
  id: string;
  date: string; // YYYY-MM-DD
  company: Company;
  type: EntryType;
  description: string;
  counterparty: string; // Cliente / Proveedor
  paymentMethod: "Contado" | "Crédito 30d" | "Transferencia" | "Tarjeta" | "Otro";
  quantity: number; // para ventas/compras
  priceSubtotal: number; // (sin IGV) para ventas y compras
  costSubtotal: number; // (sin IGV) solo para ventas (costo unitario * qty) o compras inventario
  expenseSubtotal: number; // (sin IGV) solo para gastos
  category?: string; // categoría de gasto
  igvRate: number; // 0.18 por defecto
  dueDate?: string; // fecha de vencimiento si es crédito
  status: "Pendiente" | "Pagado" | "Cobrado";
  isCOGS?: boolean; // si la compra se tratará como costo de venta
};

// --- Helpers ---
const IGV_DEFAULT = 0.18;
const fmt = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" });
const todayISO = () => new Date().toISOString().slice(0, 10);

function monthKey(d: string) {
  return d?.slice(0, 7) ?? ""; // YYYY-MM
}

function daysUntil(due?: string) {
  if (!due) return undefined;
  const now = new Date();
  const end = new Date(due + "T00:00:00");
  const diff = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  return diff;
}

function calcTotals(entry: Entry) {
  const igv = (n: number) => Math.max(0, n) * entry.igvRate;
  if (entry.type === "Venta") {
    const subtotal = entry.priceSubtotal * entry.quantity;
    const total = subtotal + igv(subtotal);
    const cost = entry.costSubtotal * entry.quantity;
    const grossMargin = subtotal - cost; // utilidad bruta sin IGV
    return { subtotal, total, cost, grossMargin, igv: igv(subtotal) };
  }
  if (entry.type === "Compra") {
    const subtotal = entry.priceSubtotal * entry.quantity;
    const total = subtotal + igv(subtotal);
    const cost = entry.isCOGS ? subtotal : 0; // si es mercadería para reventa cuenta como COGS
    return { subtotal, total, cost, grossMargin: 0, igv: igv(subtotal) };
  }
  // Gasto
  const subtotal = entry.expenseSubtotal;
  const total = subtotal + igv(subtotal);
  return { subtotal, total, cost: 0, grossMargin: 0, igv: igv(subtotal) };
}

const defaultEntry = (): Entry => ({
  id: crypto.randomUUID(),
  date: todayISO(),
  company: "Premierlatec",
  type: "Venta",
  description: "",
  counterparty: "",
  paymentMethod: "Contado",
  quantity: 1,
  priceSubtotal: 0,
  costSubtotal: 0,
  expenseSubtotal: 0,
  category: "General",
  igvRate: IGV_DEFAULT,
  status: "Pendiente",
  isCOGS: true,
});

// --- Local Storage ---
const LS_KEY = "premier_finance_records_v1";

function useRecords() {
  const [records, setRecords] = useState<Entry[]>([]);
  useEffect(() => {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      try { setRecords(JSON.parse(raw)); } catch {}
    }
  }, []);
  useEffect(() => {
    localStorage.setItem(LS_KEY, JSON.stringify(records));
  }, [records]);
  return { records, setRecords };
}

// --- Main Component ---
export default function FinanceApp() {
  const { records, setRecords } = useRecords();
  const [form, setForm] = useState<Entry>(defaultEntry());
  const [filterCompany, setFilterCompany] = useState<Company | "Todas">("Todas");
  const [filterMonth, setFilterMonth] = useState<string>(todayISO().slice(0,7));

  const filtered = useMemo(() => {
    return records.filter(r => {
      const matchesCompany = filterCompany === "Todas" || r.company === filterCompany;
      const matchesMonth = monthKey(r.date) === filterMonth;
      return matchesCompany && matchesMonth;
    });
  }, [records, filterCompany, filterMonth]);

  const monthlyAgg = useMemo(() => {
    let ventas = 0, cogs = 0, gastos = 0, igvVentas = 0, igvComprasYGastos = 0, utilidadBruta = 0;
    filtered.forEach(r => {
      const t = calcTotals(r);
      if (r.type === "Venta") {
        ventas += t.subtotal; // sin IGV
        cogs += t.cost; // costo de ventas
        utilidadBruta += t.grossMargin;
        igvVentas += t.igv;
      } else if (r.type === "Compra") {
        igvComprasYGastos += t.igv;
        if (!r.isCOGS) gastos += t.subtotal; // compras no COGS como gasto operativo
        else cogs += t.subtotal; // mercadería como costo de venta
      } else if (r.type === "Gasto") {
        gastos += t.subtotal;
        igvComprasYGastos += t.igv;
      }
    });
    const utilidadNeta = ventas - (cogs + gastos);
    const margen = ventas > 0 ? (utilidadNeta / ventas) : 0;
    return { ventas, cogs, gastos, utilidadBruta, utilidadNeta, margen, igvVentas, igvComprasYGastos };
  }, [filtered]);

  const perCompanyBars = useMemo(() => {
    const companies: Company[] = ["Premierlatec", "Premierphone", "PremierNetwork"];
    return companies.map(c => {
      const subset = records.filter(r => r.company === c && monthKey(r.date) === filterMonth);
      let ventas = 0, compras = 0, gastos = 0;
      subset.forEach(r => {
        const t = calcTotals(r);
        if (r.type === "Venta") ventas += t.subtotal;
        if (r.type === "Compra") compras += t.subtotal;
        if (r.type === "Gasto") gastos += t.subtotal;
      });
      return { name: c, Ventas: ventas, Compras: compras, Gastos: gastos };
    });
  }, [records, filterMonth]);

  const gastosPie = useMemo(() => {
    const map: Record<string, number> = {};
    filtered.filter(r => r.type === "Gasto").forEach(r => {
      const k = r.category || "General";
      const t = calcTotals(r);
      map[k] = (map[k] || 0) + t.subtotal;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  const utilidadLine = useMemo(() => {
    // últimos 6 meses del año actual
    const now = new Date(filterMonth + "-01T00:00:00");
    const points: { name: string; Utilidad: number }[] = [];
    for (let i = -5; i <= 0; i++) {
      const d = new Date(now);
      d.setMonth(now.getMonth() + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const subset = records.filter(r => monthKey(r.date) === key);
      let ventas = 0, cogs = 0, gastos = 0;
      subset.forEach(r => {
        const t = calcTotals(r);
        if (r.type === "Venta") ventas += t.subtotal;
        if (r.type === "Compra") cogs += r.isCOGS ? t.subtotal : 0;
        if (r.type === "Gasto") gastos += t.subtotal;
      });
      const utilidad = ventas - (cogs + gastos);
      points.push({ name: key, Utilidad: utilidad });
    }
    return points;
  }, [records, filterMonth]);

  function addRecord() {
    const entry = { ...form, id: crypto.randomUUID() };
    // completar dueDate si método es crédito 30d
    if (entry.paymentMethod === "Crédito 30d" && !entry.dueDate) {
      const d = new Date(entry.date + "T00:00:00");
      d.setDate(d.getDate() + 30);
      entry.dueDate = d.toISOString().slice(0, 10);
    }
    setRecords(prev => [entry, ...prev]);
    setForm(defaultEntry());
  }

  function removeRecord(id: string) {
    setRecords(prev => prev.filter(r => r.id !== id));
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(records, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `premier_finanzas_${new Date().toISOString().slice(0,10)}.json`;
    a.click(); URL.revokeObjectURL(url);
  }

  function importJSON(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const arr = JSON.parse(String(reader.result));
        if (Array.isArray(arr)) setRecords(arr);
      } catch (e) { alert("Archivo inválido"); }
    };
    reader.readAsText(file);
  }

  // --- UI ---
  return (
    <div className="min-h-screen w-full bg-white p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex items-center justify-between gap-4">
          <h1 className="text-2xl md:text-3xl font-bold">Control Financiero Mensual</h1>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={exportJSON} className="gap-2"><Download className="h-4 w-4"/> Exportar</Button>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <Input type="file" accept="application/json" className="hidden" onChange={importJSON} />
              <span className="px-3 py-2 border rounded-lg text-sm flex items-center gap-2"><Upload className="h-4 w-4"/> Importar</span>
            </label>
          </div>
        </header>

        <Tabs defaultValue="registro" className="w-full">
          <TabsList className="grid grid-cols-3 w-full max-w-xl">
            <TabsTrigger value="registro">Registro</TabsTrigger>
            <TabsTrigger value="resumen">Resumen</TabsTrigger>
            <TabsTrigger value="creditos">Créditos</TabsTrigger>
          </TabsList>

          {/* Registro */}
          <TabsContent value="registro" className="space-y-4">
            <Card className="shadow-sm">
              <CardContent className="p-4 md:p-6">
                <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
                  <div>
                    <Label>Fecha</Label>
                    <Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
                  </div>
                  <div>
                    <Label>Empresa</Label>
                    <Select value={form.company} onValueChange={(v: Company) => setForm({ ...form, company: v })}>
                      <SelectTrigger><SelectValue placeholder="Selecciona"/></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Premierlatec">Premierlatec</SelectItem>
                        <SelectItem value="Premierphone">Premierphone</SelectItem>
                        <SelectItem value="PremierNetwork">PremierNetwork</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Tipo</Label>
                    <Select value={form.type} onValueChange={(v: EntryType) => setForm({ ...form, type: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Venta">Venta</SelectItem>
                        <SelectItem value="Compra">Compra</SelectItem>
                        <SelectItem value="Gasto">Gasto</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="md:col-span-3">
                    <Label>Descripción</Label>
                    <Input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Detalle del servicio/producto"/>
                  </div>

                  <div className="md:col-span-2">
                    <Label>Cliente / Proveedor</Label>
                    <Input value={form.counterparty} onChange={e => setForm({ ...form, counterparty: e.target.value })} placeholder="Nombre"/>
                  </div>
                  <div>
                    <Label>Pago</Label>
                    <Select value={form.paymentMethod} onValueChange={(v: any) => setForm({ ...form, paymentMethod: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Contado">Contado</SelectItem>
                        <SelectItem value="Crédito 30d">Crédito 30d</SelectItem>
                        <SelectItem value="Transferencia">Transferencia</SelectItem>
                        <SelectItem value="Tarjeta">Tarjeta</SelectItem>
                        <SelectItem value="Otro">Otro</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {form.paymentMethod === "Crédito 30d" && (
                    <div>
                      <Label>Vencimiento</Label>
                      <Input type="date" value={form.dueDate || ""} onChange={e => setForm({ ...form, dueDate: e.target.value })} />
                    </div>
                  )}

                  {form.type !== "Gasto" && (
                    <>
                      <div>
                        <Label>Cantidad</Label>
                        <Input type="number" min={1} value={form.quantity} onChange={e => setForm({ ...form, quantity: Number(e.target.value || 0) })} />
                      </div>
                      <div>
                        <Label>{form.type === "Venta" ? "Precio (sin IGV)" : "Importe compra (sin IGV)"}</Label>
                        <Input type="number" min={0} value={form.priceSubtotal} onChange={e => setForm({ ...form, priceSubtotal: Number(e.target.value || 0) })} />
                      </div>
                    </>
                  )}

                  {form.type === "Venta" && (
                    <div>
                      <Label>Costo (sin IGV)</Label>
                      <Input type="number" min={0} value={form.costSubtotal} onChange={e => setForm({ ...form, costSubtotal: Number(e.target.value || 0) })} />
                    </div>
                  )}

                  {form.type === "Compra" && (
                    <div>
                      <Label>¿Mercadería (COGS)?</Label>
                      <Select value={form.isCOGS ? "si" : "no"} onValueChange={(v) => setForm({ ...form, isCOGS: v === "si" })}>
                        <SelectTrigger><SelectValue/></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="si">Sí</SelectItem>
                          <SelectItem value="no">No</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {form.type === "Gasto" && (
                    <>
                      <div>
                        <Label>Monto gasto (sin IGV)</Label>
                        <Input type="number" min={0} value={form.expenseSubtotal} onChange={e => setForm({ ...form, expenseSubtotal: Number(e.target.value || 0) })} />
                      </div>
                      <div>
                        <Label>Categoría</Label>
                        <Input value={form.category || ""} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="Ej. Marketing, Transporte"/>
                      </div>
                    </>
                  )}

                  <div>
                    <Label>IGV</Label>
                    <Input type="number" step="0.01" value={form.igvRate} onChange={e => setForm({ ...form, igvRate: Number(e.target.value || 0) })} />
                  </div>

                  <div className="md:col-span-6 flex items-center gap-3 pt-2">
                    <Button className="gap-2" onClick={addRecord}><Plus className="h-4 w-4"/> Agregar registro</Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardContent className="p-4 md:p-6 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <Label>Empresa</Label>
                    <Select value={filterCompany} onValueChange={(v: any) => setFilterCompany(v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Todas">Todas</SelectItem>
                        <SelectItem value="Premierlatec">Premierlatec</SelectItem>
                        <SelectItem value="Premierphone">Premierphone</SelectItem>
                        <SelectItem value="PremierNetwork">PremierNetwork</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Mes</Label>
                    <Input type="month" value={filterMonth} onChange={e => setFilterMonth(e.target.value)} />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 text-left">
                        <th className="p-2">Fecha</th>
                        <th className="p-2">Empresa</th>
                        <th className="p-2">Tipo</th>
                        <th className="p-2">Descripción</th>
                        <th className="p-2">Contraparte</th>
                        <th className="p-2">Pago</th>
                        <th className="p-2 text-right">Subtotal</th>
                        <th className="p-2 text-right">IGV</th>
                        <th className="p-2 text-right">Total</th>
                        <th className="p-2 text-right">Margen</th>
                        <th className="p-2">Vence</th>
                        <th className="p-2">Estado</th>
                        <th className="p-2">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(r => {
                        const t = calcTotals(r);
                        const margin = r.type === "Venta" ? t.grossMargin : 0;
                        return (
                          <tr key={r.id} className="border-b hover:bg-gray-50">
                            <td className="p-2 whitespace-nowrap">{r.date}</td>
                            <td className="p-2">{r.company}</td>
                            <td className="p-2">{r.type}</td>
                            <td className="p-2">{r.description}</td>
                            <td className="p-2">{r.counterparty}</td>
                            <td className="p-2">{r.paymentMethod}</td>
                            <td className="p-2 text-right">{fmt.format(t.subtotal)}</td>
                            <td className="p-2 text-right">{fmt.format(t.igv)}</td>
                            <td className="p-2 text-right">{fmt.format(t.total)}</td>
                            <td className="p-2 text-right">{r.type === "Venta" ? fmt.format(margin) : "-"}</td>
                            <td className="p-2">{r.dueDate || "-"}{r.paymentMethod === "Crédito 30d" && r.dueDate ? ` (${daysUntil(r.dueDate)}d)` : ""}</td>
                            <td className="p-2">{r.status}</td>
                            <td className="p-2">
                              <Button variant="ghost" size="icon" onClick={() => removeRecord(r.id)} title="Eliminar">
                                <Trash2 className="h-4 w-4"/>
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                      {filtered.length === 0 && (
                        <tr><td className="p-4 text-gray-500" colSpan={13}>Sin registros para el filtro seleccionado.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Resumen */}
          <TabsContent value="resumen" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <SummaryTile title="Ventas (sin IGV)" value={monthlyAgg.ventas} />
              <SummaryTile title="Costo de Ventas" value={monthlyAgg.cogs} />
              <SummaryTile title="Gastos Operativos" value={monthlyAgg.gastos} />
              <SummaryTile title="Utilidad Neta" value={monthlyAgg.utilidadNeta} highlight />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card className="shadow-sm">
                <CardContent className="p-4">
                  <h3 className="font-semibold mb-2">Ventas vs Compras vs Gastos (por empresa)</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={perCompanyBars}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" />
                        <YAxis />
                        <Tooltip formatter={(v: any) => fmt.format(Number(v))} />
                        <Legend />
                        <Bar dataKey="Ventas" />
                        <Bar dataKey="Compras" />
                        <Bar dataKey="Gastos" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardContent className="p-4">
                  <h3 className="font-semibold mb-2">Utilidad Neta – últimos 6 meses</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={utilidadLine}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" />
                        <YAxis />
                        <Tooltip formatter={(v: any) => fmt.format(Number(v))} />
                        <Legend />
                        <Line type="monotone" dataKey="Utilidad" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm lg:col-span-2">
                <CardContent className="p-4">
                  <h3 className="font-semibold mb-2">Gastos por categoría</h3>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={gastosPie} dataKey="value" nameKey="name" label>
                          {gastosPie.map((_, i) => (
                            <Cell key={i} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(v: any) => fmt.format(Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* Créditos */}
          <TabsContent value="creditos" className="space-y-4">
            <Card className="shadow-sm">
              <CardContent className="p-4 md:p-6">
                <h3 className="font-semibold mb-4">Cuentas por cobrar / pagar (créditos 30 días)</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 text-left">
                        <th className="p-2">Fecha</th>
                        <th className="p-2">Empresa</th>
                        <th className="p-2">Tipo</th>
                        <th className="p-2">Contraparte</th>
                        <th className="p-2">Vence</th>
                        <th className="p-2 text-right">Monto (total)</th>
                        <th className="p-2">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.filter(r => r.paymentMethod === "Crédito 30d").map(r => {
                        const { total } = calcTotals(r);
                        const d = daysUntil(r.dueDate);
                        const badge = d !== undefined ? (d < 0 ? `Vencido ${-d}d` : `${d}d`) : "";
                        return (
                          <tr key={r.id} className="border-b">
                            <td className="p-2">{r.date}</td>
                            <td className="p-2">{r.company}</td>
                            <td className="p-2">{r.type}</td>
                            <td className="p-2">{r.counterparty}</td>
                            <td className="p-2">{r.dueDate} {badge && <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${d!==undefined && d<0 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{badge}</span>}</td>
                            <td className="p-2 text-right">{fmt.format(total)}</td>
                            <td className="p-2">{r.status}</td>
                          </tr>
                        );
                      })}
                      {records.filter(r => r.paymentMethod === "Crédito 30d").length === 0 && (
                        <tr><td className="p-4 text-gray-500" colSpan={7}>Sin operaciones a crédito registradas.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function SummaryTile({ title, value, highlight=false }: { title: string; value: number; highlight?: boolean }) {
  return (
    <Card className={`shadow-sm ${highlight ? 'ring-2 ring-emerald-400' : ''}`}>
      <CardContent className="p-4">
        <div className="text-sm text-gray-500">{title}</div>
        <div className="text-2xl font-bold">{fmt.format(value)}</div>
      </CardContent>
    </Card>
  );
}
