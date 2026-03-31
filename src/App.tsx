import React, { useState, useRef } from 'react';
import { 
  FileUp, 
  FileSpreadsheet, 
  Trash2, 
  CheckCircle2, 
  AlertCircle, 
  Loader2,
  Calculator,
  Download,
  Plus
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import { extractF29Data } from './services/gemini';
import { MonthRecord } from './types';
import { cn, formatCLP, MONTHS } from './lib/utils';

export default function App() {
  const [records, setRecords] = useState<MonthRecord[]>(
    MONTHS.map((_, i) => ({
      monthIndex: i,
      year: new Date().getFullYear(),
      status: 'empty',
      errorMessage: undefined,
    }))
  );
  const [globalYear, setGlobalYear] = useState(new Date().getFullYear());
  const [accountingName, setAccountingName] = useState('');
  const [companyRut, setCompanyRut] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeMonth, setActiveMonth] = useState<number | null>(null);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>, monthIndex: number) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Update status to loading
    setRecords(prev => prev.map(r => r.monthIndex === monthIndex ? { 
      ...r, 
      status: 'loading', 
      fileName: file.name,
      errorMessage: undefined 
    } : r));

    try {
      const reader = new FileReader();
      reader.onload = async (e) => {
        const base64 = e.target?.result as string;
        try {
          const extracted = await extractF29Data(base64, file.type);
          
          // Validation: Check if the period matches the expected month and year
          const expectedMonth = (monthIndex + 1).toString().padStart(2, '0');
          const expectedPeriod = `${globalYear}${expectedMonth}`;
          
          if (extracted.periodo !== expectedPeriod) {
            setRecords(prev => prev.map(r => r.monthIndex === monthIndex ? { 
              ...r, 
              status: 'error', 
              errorMessage: `Archivo incorrecto. El periodo del documento es ${extracted.periodo}, pero se esperaba ${expectedPeriod}.` 
            } : r));
            return;
          }

          // Validation: Check if the RUT matches the companyRut
          if (!companyRut) {
            setCompanyRut(extracted.rut);
          } else if (extracted.rut !== companyRut) {
            setRecords(prev => prev.map(r => r.monthIndex === monthIndex ? { 
              ...r, 
              status: 'error', 
              errorMessage: `RUT incorrecto. El RUT del documento es ${extracted.rut}, pero se esperaba ${companyRut}.` 
            } : r));
            return;
          }

          // Calculation logic based on user requirements:
          // "no tomar en cuenta el remanente ni las notas de credito"
          // "si hay remanente tomar el codigo 520 para los creditos"
          
          // If there is a current remanente (077), it means credits > debits.
          // The user wants to use 520 (Crédito del giro) as the "pure" credit if possible.
          // Let's use 538 for Debits and 520 for Credits as requested for the "pure" calc.
          
          const ivaDebito = extracted.codigo538;
          const ivaCredito = extracted.codigo077 > 0 ? extracted.codigo520 : extracted.codigo537;
          
          const netoVenta = Math.round(ivaDebito / 0.19);
          const totalVenta = netoVenta + ivaDebito;
          
          const netoCompra = Math.round(ivaCredito / 0.19);
          const totalCompra = netoCompra + ivaCredito;

          setRecords(prev => prev.map(r => r.monthIndex === monthIndex ? {
            ...r,
            status: 'ready',
            errorMessage: undefined,
            data: {
              ivaDebito,
              ivaCredito,
              ppm: extracted.codigo062,
              remanente: extracted.codigo077,
              facturaRet: extracted.codigo587,
              honorarios: 0, // Manual input
              netoVenta,
              totalVenta,
              netoCompra,
              totalCompra,
              rut: extracted.rut
            }
          } : r));
        } catch (error) {
          console.error(error);
          setRecords(prev => prev.map(r => r.monthIndex === monthIndex ? { 
            ...r, 
            status: 'error', 
            errorMessage: "No se pudo extraer la información del documento. Asegúrate de que sea un F29 válido." 
          } : r));
        }
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error(error);
      setRecords(prev => prev.map(r => r.monthIndex === monthIndex ? { 
        ...r, 
        status: 'error', 
        errorMessage: "Error al procesar el archivo." 
      } : r));
    }
  };

  const handleHonorariosChange = (monthIndex: number, value: number) => {
    setRecords(prev => prev.map(r => 
      r.monthIndex === monthIndex && r.data 
        ? { ...r, data: { ...r.data, honorarios: value } } 
        : r
    ));
  };

  const clearRecord = (monthIndex: number) => {
    const updatedRecords = records.map(r => 
      r.monthIndex === monthIndex 
        ? { monthIndex, year: globalYear, status: 'empty', errorMessage: undefined } 
        : r
    );
    setRecords(updatedRecords);
    
    // Reset companyRut if no records are ready
    if (!updatedRecords.some(r => r.status === 'ready')) {
      setCompanyRut(null);
    }
  };

  const clearAllRecords = () => {
    setRecords(MONTHS.map((_, i) => ({
      monthIndex: i,
      year: globalYear,
      status: 'empty',
      errorMessage: undefined,
    })));
    setCompanyRut(null);
  };

  const exportToExcel = () => {
    const dataToExport = records
      .filter(r => r.status === 'ready' && r.data)
      .map(r => ({
        Mes: MONTHS[r.monthIndex],
        'Neto Venta': r.data!.netoVenta,
        'IVA Débito (538)': r.data!.ivaDebito,
        'Total Venta': r.data!.totalVenta,
        'Neto Compra': r.data!.netoCompra,
        'IVA Crédito (537/520)': r.data!.ivaCredito,
        'Total Compra': r.data!.totalCompra,
        'PPM (062)': r.data!.ppm,
        'Remanente (077)': r.data!.remanente,
        'Factura Ret (587)': r.data!.facturaRet,
        'Honorarios (Manual)': r.data!.honorarios,
      }));

    if (dataToExport.length === 0) {
      alert("No hay datos para exportar. Sube al menos un archivo.");
      return;
    }

    // Calculate totals
    const totals = dataToExport.reduce((acc, curr) => {
      Object.keys(curr).forEach(key => {
        if (key !== 'Mes') {
          acc[key] = (acc[key] || 0) + (curr[key as keyof typeof curr] as number);
        }
      });
      return acc;
    }, { Mes: 'TOTAL' } as any);

    // Create title row
    const title = [[`Resumen Tributario - ${accountingName || 'Sin Nombre'} - Año ${globalYear}`], []];
    const ws = XLSX.utils.aoa_to_sheet(title);
    
    // Add data starting from row 3 (A3)
    XLSX.utils.sheet_add_json(ws, [...dataToExport, totals], { origin: "A3" });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Resumen F29");
    
    // Auto-size columns
    const colWidths = Object.keys(dataToExport[0]).map(key => ({
      wch: Math.max(key.length, 15)
    }));
    ws['!cols'] = colWidths;

    XLSX.writeFile(wb, `Resumen_${accountingName || 'Impuestos'}_${globalYear}.xlsx`);
  };

  const totalSummary = records.reduce((acc, r) => {
    if (r.status === 'ready' && r.data) {
      acc.netoVenta += r.data.netoVenta;
      acc.ivaDebito += r.data.ivaDebito;
      acc.netoCompra += r.data.netoCompra;
      acc.ivaCredito += r.data.ivaCredito;
      acc.ppm += r.data.ppm;
      acc.facturaRet += r.data.facturaRet;
      acc.honorarios += r.data.honorarios;
    }
    return acc;
  }, { netoVenta: 0, ivaDebito: 0, netoCompra: 0, ivaCredito: 0, ppm: 0, facturaRet: 0, honorarios: 0 });

  const handleYearChange = (year: number) => {
    setGlobalYear(year);
    setRecords(MONTHS.map((_, i) => ({
      monthIndex: i,
      year: year,
      status: 'empty',
      errorMessage: undefined,
    })));
    setCompanyRut(null);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans p-4 md:p-8">
      <header className="max-w-7xl mx-auto mb-12 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="bg-blue-600 p-2 rounded-lg text-white">
              <Calculator size={24} />
            </div>
            <h1 className="text-3xl font-bold tracking-tight">Resumen F29</h1>
          </div>
          <p className="text-gray-500 max-w-md">
            Sube tus formularios mensuales del SII para generar el resumen anual de IVA, Neto, PPM y Honorarios.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-col">
            <label className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Nombre Contabilidad</label>
            <input 
              type="text" 
              placeholder="Ej: Empresa S.A."
              value={accountingName}
              onChange={(e) => setAccountingName(e.target.value)}
              className="bg-white border border-gray-200 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 w-64 font-medium"
            />
          </div>
          <div className="flex flex-col">
            <label className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Año Fiscal</label>
            <input 
              type="number" 
              value={globalYear}
              onChange={(e) => handleYearChange(parseInt(e.target.value))}
              className="bg-white border border-gray-200 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 w-24 font-medium"
            />
          </div>
          <button
            onClick={exportToExcel}
            className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-6 py-2.5 rounded-lg font-semibold transition-all shadow-sm self-end"
          >
            <FileSpreadsheet size={20} />
            Exportar Excel
          </button>
          {records.some(r => r.status !== 'empty') && (
            <button
              onClick={clearAllRecords}
              className="flex items-center gap-2 bg-white border border-red-200 text-red-600 hover:bg-red-50 px-6 py-2.5 rounded-lg font-semibold transition-all shadow-sm self-end"
            >
              <Trash2 size={20} />
              Limpiar Todo
            </button>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto space-y-12">
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {records.map((record) => (
            <MonthCard 
              key={record.monthIndex}
              record={record}
              onUpload={(e) => handleFileUpload(e, record.monthIndex)}
              onHonorariosChange={(val) => handleHonorariosChange(record.monthIndex, val)}
              onClear={() => clearRecord(record.monthIndex)}
            />
          ))}
        </section>

        {records.some(r => r.status === 'ready') && (
          <section className="bg-white rounded-3xl border border-gray-100 shadow-xl overflow-hidden">
            <div className="p-8 border-b border-gray-50 bg-gray-50/50">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Calculator className="text-blue-500" size={20} />
                Resumen Acumulado {globalYear}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/30">
                    <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-wider border-b">Concepto</th>
                    <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-wider border-b text-right">Total Acumulado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  <tr>
                    <td className="p-4 text-sm text-gray-600">Neto Ventas Estimado</td>
                    <td className="p-4 text-sm font-bold text-right">{formatCLP(totalSummary.netoVenta)}</td>
                  </tr>
                  <tr>
                    <td className="p-4 text-sm text-gray-600">IVA Débito (Total)</td>
                    <td className="p-4 text-sm font-bold text-right text-blue-600">{formatCLP(totalSummary.ivaDebito)}</td>
                  </tr>
                  <tr>
                    <td className="p-4 text-sm text-gray-600">IVA Crédito (Total)</td>
                    <td className="p-4 text-sm font-bold text-right text-green-600">{formatCLP(totalSummary.ivaCredito)}</td>
                  </tr>
                  <tr>
                    <td className="p-4 text-sm text-gray-600">PPM Pagado</td>
                    <td className="p-4 text-sm font-bold text-right">{formatCLP(totalSummary.ppm)}</td>
                  </tr>
                  <tr>
                    <td className="p-4 text-sm text-gray-600">Factura Retención (587)</td>
                    <td className="p-4 text-sm font-bold text-right text-orange-600">{formatCLP(totalSummary.facturaRet)}</td>
                  </tr>
                  <tr>
                    <td className="p-4 text-sm text-gray-600">Honorarios Registrados</td>
                    <td className="p-4 text-sm font-bold text-right text-purple-600">{formatCLP(totalSummary.honorarios)}</td>
                  </tr>
                  <tr className="bg-blue-50/30">
                    <td className="p-4 text-sm font-bold text-gray-800">Diferencia IVA (Débito - Crédito)</td>
                    <td className={cn(
                      "p-4 text-sm font-black text-right",
                      totalSummary.ivaDebito - totalSummary.ivaCredito > 0 ? "text-red-600" : "text-green-600"
                    )}>
                      {formatCLP(totalSummary.ivaDebito - totalSummary.ivaCredito)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      <footer className="max-w-7xl mx-auto mt-16 pt-8 border-t border-gray-200 text-center text-gray-400 text-sm">
        <p>© {new Date().getFullYear()} Sistema de Resumen Tributario F29</p>
      </footer>
    </div>
  );
}

interface MonthCardProps {
  record: MonthRecord;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void | Promise<void>;
  onHonorariosChange: (val: number) => void;
  onClear: () => void;
}

const MonthCard: React.FC<MonthCardProps> = ({ 
  record, 
  onUpload, 
  onHonorariosChange, 
  onClear 
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <motion.div 
      layout
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "bg-white rounded-2xl border p-5 transition-all duration-300",
        record.status === 'ready' ? "border-blue-100 shadow-md" : "border-gray-100 shadow-sm"
      )}
    >
      <div className="flex justify-between items-start mb-4">
        <div>
          <h3 className="text-lg font-bold text-gray-800 leading-none">{MONTHS[record.monthIndex]}</h3>
          {record.fileName && (
            <span className="text-[10px] text-gray-400 font-medium mt-1 block truncate max-w-[120px]">
              {record.fileName}
            </span>
          )}
        </div>
        {record.status === 'ready' && (
          <button 
            onClick={onClear}
            className="text-gray-300 hover:text-red-500 transition-colors"
          >
            <Trash2 size={18} />
          </button>
        )}
      </div>

      <div className="relative">
        {record.status === 'empty' && (
          <div 
            onClick={() => inputRef.current?.click()}
            className="border-2 border-dashed border-gray-200 rounded-xl p-8 flex flex-col items-center justify-center cursor-pointer hover:border-blue-400 hover:bg-blue-50 transition-all group"
          >
            <FileUp className="text-gray-300 group-hover:text-blue-500 mb-2" size={32} />
            <span className="text-sm font-medium text-gray-400 group-hover:text-blue-600">Subir F29</span>
            <input 
              type="file" 
              ref={inputRef}
              onChange={onUpload}
              accept="application/pdf,image/*"
              className="hidden"
            />
          </div>
        )}

        {record.status === 'loading' && (
          <div className="border border-gray-100 rounded-xl p-8 flex flex-col items-center justify-center bg-gray-50">
            <Loader2 className="text-blue-500 animate-spin mb-2" size={32} />
            <span className="text-sm font-medium text-gray-500">Procesando...</span>
            {record.fileName && (
              <span className="text-[10px] text-gray-400 mt-1 truncate max-w-full italic">
                {record.fileName}
              </span>
            )}
          </div>
        )}

        {record.status === 'error' && (
          <div className="border border-red-100 rounded-xl p-6 flex flex-col items-center justify-center bg-red-50 text-center">
            <AlertCircle className="text-red-500 mb-2" size={32} />
            <span className="text-sm font-bold text-red-600 mb-1">Error en el archivo</span>
            {record.fileName && (
              <span className="text-[10px] text-red-400 mb-2 truncate max-w-full font-medium">
                {record.fileName}
              </span>
            )}
            <p className="text-[10px] text-red-500 mb-3 leading-tight">
              {record.errorMessage || "No se pudo leer el documento."}
            </p>
            <button 
              onClick={() => inputRef.current?.click()}
              className="text-xs font-bold text-red-700 underline hover:text-red-800"
            >
              Intentar con otro archivo
            </button>
            <input 
              type="file" 
              ref={inputRef}
              onChange={onUpload}
              accept="application/pdf,image/*"
              className="hidden"
            />
          </div>
        )}

        {record.status === 'ready' && record.data && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-blue-50/50 p-3 rounded-lg">
                <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider mb-1">IVA Débito</p>
                <p className="text-sm font-bold text-blue-700">{formatCLP(record.data.ivaDebito)}</p>
              </div>
              <div className="bg-green-50/50 p-3 rounded-lg">
                <p className="text-[10px] font-bold text-green-400 uppercase tracking-wider mb-1">IVA Crédito</p>
                <p className="text-sm font-bold text-green-700">{formatCLP(record.data.ivaCredito)}</p>
              </div>
            </div>

            <div className="space-y-2 border-t border-gray-50 pt-3">
              <div className="flex justify-between text-xs">
                <span className="text-gray-400">Neto Venta:</span>
                <span className="font-medium text-gray-600">{formatCLP(record.data.netoVenta)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-gray-400">PPM (062):</span>
                <span className="font-medium text-gray-600">{formatCLP(record.data.ppm)}</span>
              </div>
              {record.data.facturaRet > 0 && (
                <div className="flex justify-between text-xs">
                  <span className="text-orange-400">Factura Ret (587):</span>
                  <span className="font-medium text-orange-600">{formatCLP(record.data.facturaRet)}</span>
                </div>
              )}
              {record.data.remanente > 0 && (
                <div className="flex justify-between text-xs">
                  <span className="text-orange-400">Remanente (077):</span>
                  <span className="font-medium text-orange-600">{formatCLP(record.data.remanente)}</span>
                </div>
              )}
              {record.data.rut && (
                <div className="flex justify-between text-[10px] pt-1 border-t border-gray-50 mt-1">
                  <span className="text-gray-400">RUT:</span>
                  <span className="font-medium text-gray-500">{record.data.rut}</span>
                </div>
              )}
            </div>

            <div className="pt-2">
              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">Honorarios Manuales</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
                <input 
                  type="number"
                  value={record.data.honorarios || ''}
                  onChange={(e) => onHonorariosChange(parseInt(e.target.value) || 0)}
                  placeholder="0"
                  className="w-full bg-gray-50 border border-gray-100 rounded-lg py-2 pl-7 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};
