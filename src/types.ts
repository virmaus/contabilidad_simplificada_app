export interface MonthRecord {
  monthIndex: number; // 0-11
  year: number;
  fileName?: string;
  data?: {
    ivaDebito: number;  // Cod 538
    ivaCredito: number; // Cod 537 or 520 based on logic
    ppm: number;        // Cod 062
    remanente: number;  // Cod 077
    honorarios: number; // Manual input
    netoVenta: number;
    totalVenta: number;
    netoCompra: number;
    totalCompra: number;
    facturaRet: number; // Cod 587
    rut?: string;       // Cod 003
  };
  status: 'empty' | 'loading' | 'ready' | 'error';
  errorMessage?: string;
  pdfUrl?: string;
}
