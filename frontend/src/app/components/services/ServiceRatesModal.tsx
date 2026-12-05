import { useCallback, useEffect, useState } from 'react';
import { Loader2, Trash2, Edit, Check, X, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { BaseModal } from '../ui/BaseModal';
import { MoneyInput } from '../ui/MoneyInput';
import { serviceUsersApi, ServiceUser, ServiceUserRateType } from '../../api/service-users.service';
import { usersService } from '../../api/users.service';
import type { FrontendUser } from '../../api/users.types';
import type { BackendService } from '../../api/services.service';
import { formatCurrency } from '../../utils/formatters';
import { getErrorMessage } from '../../utils/errors';

const inputCls = 'w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

function validateRate(type: ServiceUserRateType, value: number | ''): string | null {
  if (value === '' || !Number.isInteger(Number(value)) || Number(value) < 0) return "Qiymat butun musbat son bo'lishi kerak";
  if (type === 'PERCENT' && Number(value) > 100) return "Foiz 0–100 oralig'ida bo'lishi kerak";
  return null;
}

function RateValue({ type, value }: { type: ServiceUserRateType; value: number }) {
  return <>{type === 'PERCENT' ? `${Number(value)}%` : formatCurrency(Number(value))}</>;
}

/**
 * Xizmat bo'yicha shifokor stavkalari (ServiceUser): ro'yxat + qo'shish/tahrirlash/o'chirish
 */
export function ServiceRatesModal({ service, canEdit, onClose, onChanged }: {
  service: BackendService;
  canEdit: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [rates, setRates] = useState<ServiceUser[]>([]);
  const [doctors, setDoctors] = useState<FrontendUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newRate, setNewRate] = useState<{ user_id: string; type: ServiceUserRateType; value: number | '' }>({ user_id: '', type: 'PERCENT', value: '' });
  const [editId, setEditId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<{ type: ServiceUserRateType; value: number | '' }>({ type: 'PERCENT', value: '' });
  // O'chirishni tasdiqlash — qatorning o'zida (modal ichida ikkinchi modal ochmaslik uchun)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await serviceUsersApi.findMany({ service_id: service.id, limit: 100 });
      setRates(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      toast.error(getErrorMessage(err, "Stavkalarni yuklab bo'lmadi"));
    } finally {
      setLoading(false);
    }
  }, [service.id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!canEdit) return;
    usersService.getAll({ limit: 100, status: 'ACTIVE' })
      .then(res => setDoctors(res.users.filter(u => u.role && ['Doctor', 'Nurse'].includes(u.role.name))))
      .catch(() => setDoctors([]));
  }, [canEdit]);

  const availableDoctors = doctors.filter(d => !rates.some(r => r.user_id === d.id));

  const handleAdd = async () => {
    if (saving) return;
    if (!newRate.user_id) { toast.error('Shifokorni tanlang'); return; }
    const err = validateRate(newRate.type, newRate.value);
    if (err) { toast.error(err); return; }
    try {
      setSaving(true);
      await serviceUsersApi.create({
        service_id: service.id,
        user_id: Number(newRate.user_id),
        type: newRate.type,
        value: Number(newRate.value),
      });
      toast.success("Stavka qo'shildi");
      setNewRate({ user_id: '', type: 'PERCENT', value: '' });
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (id: number) => {
    if (saving) return;
    const err = validateRate(editForm.type, editForm.value);
    if (err) { toast.error(err); return; }
    try {
      setSaving(true);
      await serviceUsersApi.update(id, { type: editForm.type, value: Number(editForm.value) });
      toast.success('Stavka yangilandi');
      setEditId(null);
      await load();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (saving) return;
    try {
      setSaving(true);
      await serviceUsersApi.remove(id);
      setConfirmDeleteId(null);
      toast.success("Stavka o'chirildi");
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal title={`Shifokor stavkalari — ${service.name}`} onClose={onClose} size="xl" scrollable>
      <p className="text-xs text-muted-foreground -mt-2">
        Xizmat narxi: <span className="font-medium text-foreground">{formatCurrency(service.price)}</span>.
        Foiz (PERCENT) — 0–100, belgilangan summa (FIXED) — so'mda.
      </p>

      {loading ? (
        <div className="flex items-center justify-center py-8"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : rates.length === 0 ? (
        <div className="text-center py-6 text-sm text-muted-foreground">Stavkalar belgilanmagan</div>
      ) : (
        <div className="space-y-1.5">
          {rates.map(r => (
            <div key={r.id} className="flex items-center gap-2 px-3 py-2 bg-muted/30 rounded-lg text-sm">
              <div className="flex-1 min-w-0">
                <div className="font-medium truncate">{r.user?.full_name || `#${r.user_id}`}</div>
                {r.status && r.status !== 'ACTIVE' && <div className="text-xs text-muted-foreground">{r.status}</div>}
              </div>
              {editId === r.id ? (
                <>
                  <select value={editForm.type} onChange={e => setEditForm({ ...editForm, type: e.target.value as ServiceUserRateType })}
                    className="px-2 py-1.5 rounded-lg border border-border bg-background text-xs">
                    <option value="PERCENT">Foiz</option>
                    <option value="FIXED">Summa</option>
                  </select>
                  <MoneyInput value={editForm.value} onChange={v => setEditForm({ ...editForm, value: v })}
                    className="w-28 px-2 py-1.5 rounded-lg border border-border bg-background text-xs" />
                  <button onClick={() => handleUpdate(r.id)} disabled={saving} className="p-1.5 rounded-lg hover:bg-green-50 text-green-600 disabled:opacity-50" title="Saqlash"><Check size={14} /></button>
                  <button onClick={() => setEditId(null)} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground" title="Bekor"><X size={14} /></button>
                </>
              ) : confirmDeleteId === r.id ? (
                <>
                  <span className="text-xs text-red-600 font-medium">O'chirilsinmi?</span>
                  <button onClick={() => handleDelete(r.id)} disabled={saving}
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs hover:bg-red-700 disabled:opacity-50 flex items-center gap-1">
                    {saving && <Loader2 size={12} className="animate-spin" />}Ha
                  </button>
                  <button onClick={() => setConfirmDeleteId(null)} disabled={saving}
                    className="px-2.5 py-1 rounded-lg border border-border text-xs hover:bg-muted disabled:opacity-50">Yo'q</button>
                </>
              ) : (
                <>
                  <span className="font-semibold"><RateValue type={r.type} value={r.value} /></span>
                  {canEdit && (
                    <>
                      <button onClick={() => { setConfirmDeleteId(null); setEditId(r.id); setEditForm({ type: r.type, value: Math.round(Number(r.value)) }); }}
                        className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground" title="Tahrirlash"><Edit size={14} /></button>
                      <button onClick={() => { setEditId(null); setConfirmDeleteId(r.id); }} disabled={saving}
                        className="p-1.5 rounded-lg hover:bg-red-50 text-red-500 disabled:opacity-50" title="O'chirish"><Trash2 size={14} /></button>
                    </>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {canEdit && (
        <div className="border-t border-border pt-4 space-y-2">
          <p className="text-sm font-medium">Yangi stavka</p>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px_140px_auto] gap-2">
            <select value={newRate.user_id} onChange={e => setNewRate({ ...newRate, user_id: e.target.value })} className={inputCls}>
              <option value="">— Shifokor / hamshira —</option>
              {availableDoctors.map(d => (
                <option key={d.id} value={d.id}>
                  {d.fullName || d.login}{d.role?.name === 'Nurse' ? ' (Hamshira)' : ''}
                </option>
              ))}
            </select>
            <select value={newRate.type} onChange={e => setNewRate({ ...newRate, type: e.target.value as ServiceUserRateType })} className={inputCls}>
              <option value="PERCENT">Foiz (%)</option>
              <option value="FIXED">Summa</option>
            </select>
            <MoneyInput value={newRate.value} onChange={v => setNewRate({ ...newRate, value: v })} className={inputCls}
              placeholder={newRate.type === 'PERCENT' ? '0–100' : "so'm"} />
            <button onClick={handleAdd} disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Qo'shish
            </button>
          </div>
        </div>
      )}
    </BaseModal>
  );
}
