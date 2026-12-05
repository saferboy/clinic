import { useEffect, useState } from 'react';
import { X, Loader2, Phone, Wallet, Calendar, CreditCard } from 'lucide-react';
import { clientsApi, Client, ClientBalance, ClientVisitRow, ClientPaymentRow } from '../../api/clients.service';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/formatters';
import { getErrorMessage } from '../../utils/errors';

const visitStatusLabels: Record<string, string> = {
  SCHEDULED: 'Kutilmoqda',
  IN_PROGRESS: 'Jarayonda',
  COMPLETED: 'Yakunlangan',
  DONE: 'Bajarilgan',
  CANCELLED: 'Bekor qilingan',
  NO_SHOW: 'Kelmadi',
};

/**
 * Mijoz tafsilotlari: balans (avans/qarz), so'nggi tashriflar va to'lovlar
 */
export function ClientDetailDrawer({ client, onClose }: { client: Client; onClose: () => void }) {
  const [balance, setBalance] = useState<ClientBalance | null>(null);
  const [visits, setVisits] = useState<ClientVisitRow[]>([]);
  const [payments, setPayments] = useState<ClientPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.allSettled([
      clientsApi.getBalance(client.id),
      clientsApi.getVisits(client.id, { limit: 10 }),
      clientsApi.getPayments(client.id, { limit: 10 }),
    ]).then(([b, v, p]) => {
      if (cancelled) return;
      if (b.status === 'fulfilled') setBalance(b.value.data);
      if (v.status === 'fulfilled') setVisits(Array.isArray(v.value.data) ? v.value.data : []);
      if (p.status === 'fulfilled') setPayments(Array.isArray(p.value.data) ? p.value.data : []);
      const failed = [b, v, p].find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
      if (failed) setError(getErrorMessage(failed.reason, "Ba'zi ma'lumotlarni yuklab bo'lmadi"));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [client.id]);

  const bal = balance?.balance ?? client.balance ?? 0;

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-40" onClick={onClose} />
      <div className="fixed right-0 top-0 h-full w-full max-w-md bg-background border-l border-border shadow-2xl z-50 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <p className="font-semibold text-base">{client.full_name}</p>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1"><Phone size={11} />{client.phone}</p>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-muted rounded-lg transition-colors"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center h-40">
              <Loader2 size={24} className="animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {error && (
                <div className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-900/20 text-xs text-red-600">{error}</div>
              )}

              {/* Balans */}
              <div className="border border-border rounded-xl p-4 space-y-3">
                <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5"><Wallet size={13} />Balans</p>
                <div className="flex items-baseline justify-between">
                  <span className={`text-2xl font-bold ${bal < 0 ? 'text-red-600' : bal > 0 ? 'text-green-600' : 'text-foreground'}`}>
                    {bal < 0 ? '-' : ''}{formatCurrency(bal)}
                  </span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${bal < 0 ? 'bg-red-100 text-red-700' : bal > 0 ? 'bg-green-100 text-green-700' : 'bg-muted text-muted-foreground'}`}>
                    {bal < 0 ? 'Qarz' : bal > 0 ? 'Avans' : 'Hisob-kitob teng'}
                  </span>
                </div>
                {balance && (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-muted/30 rounded-lg p-2">
                      <div className="text-muted-foreground">Xizmatlar summasi</div>
                      <div className="font-medium">{formatCurrency(balance.totalCharged)}</div>
                    </div>
                    <div className="bg-muted/30 rounded-lg p-2">
                      <div className="text-muted-foreground">To'langan</div>
                      <div className="font-medium">{formatCurrency(balance.totalPaid)}</div>
                    </div>
                    <div className="bg-muted/30 rounded-lg p-2">
                      <div className="text-muted-foreground">Oldindan to'lov</div>
                      <div className="font-medium">{formatCurrency(balance.totalPrepaid)}</div>
                    </div>
                    <div className="bg-muted/30 rounded-lg p-2">
                      <div className="text-muted-foreground">Qaytarilgan</div>
                      <div className="font-medium">{formatCurrency(balance.totalRefund)}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Tashriflar */}
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5"><Calendar size={13} />So'nggi tashriflar</p>
                {visits.length === 0 ? (
                  <div className="text-xs text-muted-foreground py-3 text-center">Tashriflar yo'q</div>
                ) : (
                  <div className="space-y-1.5">
                    {visits.map(v => (
                      <div key={v.id} className="flex items-center justify-between py-2 px-3 bg-muted/30 rounded-lg text-xs">
                        <div>
                          <div className="font-medium">{formatDateTime(v.visit_date)}</div>
                          <div className="text-muted-foreground">{v.doctor?.full_name || '—'} · {visitStatusLabels[v.status] || v.status}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-medium">{formatCurrency(Number(v.total_amount))}</div>
                          {Number(v.debt_amount) > 0 && !['CANCELLED', 'NO_SHOW'].includes(v.status) && <div className="text-red-500">Qarz: {formatCurrency(Number(v.debt_amount))}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* To'lovlar */}
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5"><CreditCard size={13} />So'nggi to'lovlar</p>
                {payments.length === 0 ? (
                  <div className="text-xs text-muted-foreground py-3 text-center">To'lovlar yo'q</div>
                ) : (
                  <div className="space-y-1.5">
                    {payments.map(p => (
                      <div key={p.id} className="flex items-center justify-between py-2 px-3 bg-muted/30 rounded-lg text-xs">
                        <div>
                          <div className={`font-medium ${p.payment_type === 'OUTCOME' ? 'text-red-600' : 'text-green-600'}`}>
                            {p.payment_type === 'OUTCOME' ? '-' : '+'}{formatCurrency(Number(p.amount))}
                          </div>
                          {p.description && <div className="text-muted-foreground">{p.description}</div>}
                        </div>
                        <div className="text-muted-foreground text-right">
                          {formatDate(p.payment_date)}
                          {p.visit && <div>Tashrif #{p.visit.id}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
