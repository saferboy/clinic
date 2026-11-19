import { useEffect, useRef, useState } from 'react';
import { Loader2, ScrollText } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { ApiResponse } from '../api/client';
import { PaginationBar } from '../components/ui/PaginationBar';
import { formatDateTime } from '../utils/formatters';
import { getErrorMessage } from '../utils/errors';

interface AuditLog {
  id: number;
  user_id: number | null;
  login: string | null;
  action: string;
  entity: string | null;
  entity_id: number | null;
  success: boolean;
  details: unknown;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: 'Kirish',
  LOGIN_FAILED: 'Kirish (xato)',
  LOGOUT: 'Chiqish',
  PASSWORD_CHANGED: "Parol o'zgartirildi",
  PASSWORD_RESET: 'Parol tiklandi',
  USER_CREATED: 'Foydalanuvchi yaratildi',
  USER_UPDATED: 'Foydalanuvchi yangilandi',
  USER_DELETED: "Foydalanuvchi o'chirildi",
  ROLE_CREATED: 'Rol yaratildi',
  ROLE_UPDATED: 'Rol yangilandi',
  ROLE_DELETED: "Rol o'chirildi",
};

const LIMIT = 20;

/** Audit jurnali (faqat SuperAdmin/Admin) — faqat o'qish */
export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const reqId = useRef(0);

  useEffect(() => {
    const id = ++reqId.current;
    const q = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
    if (action) q.set('action', action);
    if (dateFrom) q.set('date_from', dateFrom);
    if (dateTo) q.set('date_to', dateTo);
    setLoading(true);
    api.get<ApiResponse<AuditLog[]>>(`/audit-logs?${q}`, true)
      .then(res => {
        if (id !== reqId.current) return;
        setLogs(Array.isArray(res.data) ? res.data : []);
        setTotal(res.pagination?.total ?? 0);
        setTotalPages(res.pagination?.totalPages || 1);
      })
      .catch(err => { if (id === reqId.current) toast.error(getErrorMessage(err, 'Audit jurnalini yuklab bo\'lmadi')); })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, [action, dateFrom, dateTo, page]);

  const inputCls = 'px-3 py-2 rounded-xl border border-border bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 mr-auto">
          <ScrollText size={18} className="text-blue-600" />
          <h3 className="font-semibold text-foreground">Audit jurnali ({total} ta)</h3>
        </div>
        <select value={action} onChange={e => { setAction(e.target.value); setPage(1); }} className={inputCls}>
          <option value="">Barcha amallar</option>
          {Object.entries(ACTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(1); }} className={inputCls} />
        <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setPage(1); }} className={inputCls} />
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Vaqt</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Foydalanuvchi</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Amal</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Obyekt</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Natija</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">IP</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-12 text-center text-muted-foreground"><Loader2 size={18} className="inline animate-spin mr-2" />Yuklanmoqda...</td></tr>
              ) : logs.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">Yozuvlar topilmadi</td></tr>
              ) : logs.map(log => (
                <tr key={log.id} className="border-b border-border last:border-0 hover:bg-muted/20">
                  <td className="px-4 py-3 text-xs whitespace-nowrap">{formatDateTime(log.created_at)}</td>
                  <td className="px-4 py-3 text-xs">{log.login || (log.user_id ? `#${log.user_id}` : '—')}</td>
                  <td className="px-4 py-3 text-xs font-medium">{ACTION_LABELS[log.action] || log.action}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{log.entity ? `${log.entity}${log.entity_id ? ` #${log.entity_id}` : ''}` : '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${log.success ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                      {log.success ? 'Muvaffaqiyatli' : 'Xato'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground" title={log.user_agent || undefined}>{log.ip || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="border-t border-border px-4 py-3">
            <PaginationBar page={page} totalPages={totalPages} total={total} limit={LIMIT} onPageChange={setPage} />
          </div>
        )}
      </div>
    </div>
  );
}
