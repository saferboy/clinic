import { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Search, Calendar, List, Edit, Eye, Clock, Loader2, ChevronLeft, ChevronRight, CreditCard, CheckCircle, AlertCircle, Stethoscope, Home, DollarSign, X, Award, Phone, Trash2, Download } from 'lucide-react';
import { PaginationBar } from '../components/ui/PaginationBar';
import { BaseModal } from '../components/ui/BaseModal';
import { MoneyInput } from '../components/ui/MoneyInput';
import { formatCurrency, formatDate, formatTime, formatDateTime, formatNumber } from '../utils/formatters';
import { toast } from 'sonner';
import { visitsApi, Visit, CreateVisitDto, UpdateVisitStatusDto } from '../api/visits.service';
import { clientsApi, Client } from '../api/clients.service';
import { roomsApi } from '../api/rooms.service';
import { paymentsApi } from '../api/payments.service';
import { usersService } from '../api/users.service';
import type { FrontendUser } from '../api/users.types';
import { api, saveBlob } from '../api/client';
import { useDebounce } from '../hooks/useDebounce';
import { getErrorMessage } from '../utils/errors';
import { isPhoneQuery, completePhoneOrNull } from '../utils/phone';
import { usePermissions } from '../contexts/AuthContext';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';

export interface Service {
  id: number;
  name: string;
  price: number;
  duration_min: number;
  department?: { id: number; name: string };
}

export interface Room {
  id: number;
  name: string;
  room_number: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'CLOSED';
}

const statusOptions = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'DONE', 'CANCELLED', 'NO_SHOW'] as const;

const getStatusColor = (status: string) => {
  const colors: Record<string, string> = {
    SCHEDULED: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
    IN_PROGRESS: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
    COMPLETED: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
    DONE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
    CANCELLED: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
    NO_SHOW: 'bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-400',
  };
  return colors[status] || 'bg-gray-100 text-gray-700';
};

const getStatusLabel = (status: string) => {
  const labels: Record<string, string> = {
    SCHEDULED: 'Kutilmoqda',
    IN_PROGRESS: 'Jarayonda',
    COMPLETED: 'Yakunlangan',
    DONE: 'Bajarilgan',
    CANCELLED: 'Bekor qilingan',
    NO_SHOW: 'Kelmadi',
  };
  return labels[status] || status;
};

/**
 * Backend bilan bir xil ruxsat etilgan holat o'tishlari:
 * SCHEDULED → IN_PROGRESS | COMPLETED | CANCELLED | NO_SHOW
 * IN_PROGRESS → COMPLETED | CANCELLED
 * COMPLETED → DONE (faqat qarz ≤ 0 bo'lsa)
 * DONE / CANCELLED / NO_SHOW — yakuniy
 */
const STATUS_TRANSITIONS: Record<string, string[]> = {
  SCHEDULED: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['DONE'],
  DONE: [],
  CANCELLED: [],
  NO_SHOW: [],
};

const getNextStatuses = (visit: Pick<Visit, 'status' | 'debt_amount'>): string[] =>
  (STATUS_TRANSITIONS[visit.status] ?? []).filter(s => s !== 'DONE' || Number(visit.debt_amount ?? 0) <= 0);

/** Lokal sana YYYY-MM-DD (toISOString UTC ga o'tkazib yuboradi) */
const toLocalDateStr = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/** Haftaning dushanbasi (lokal, 00:00) */
const startOfWeek = (d: Date) => {
  const res = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = (res.getDay() + 6) % 7; // Du=0 ... Ya=6
  res.setDate(res.getDate() - diff);
  return res;
};

function VisitModal({ visit, onClose, onSave, isLoading }: {
  visit: Partial<Visit> | null;
  onClose: () => void;
  onSave: (v: CreateVisitDto, status?: string) => void;
  isLoading: boolean;
}) {
  const isEdit = !!visit?.id;
  const initialDate = visit?.visit_date ? new Date(visit.visit_date) : null;
  const [form, setForm] = useState({
    client_id: visit?.client?.id || 0,
    doctor_id: visit?.doctor?.id || undefined as number | undefined,
    room_id: undefined as number | undefined,
    service_ids: [] as number[],
    // Lokal vaqt bo'yicha o'qish (UTC emas)
    visit_date: initialDate ? toLocalDateStr(initialDate) : toLocalDateStr(new Date()),
    visit_time: initialDate
      ? `${String(initialDate.getHours()).padStart(2, '0')}:${String(initialDate.getMinutes()).padStart(2, '0')}`
      : '',
    description: visit?.description || '',
    status: (visit?.status || 'SCHEDULED') as string,
  });
  const [services, setServices] = useState<Service[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [doctors, setDoctors] = useState<FrontendUser[]>([]);
  const [selectedClient, setSelectedClient] = useState<{ id: number; full_name: string } | null>(
    visit?.client ? { id: visit.client.id, full_name: visit.client.full_name } : null
  );

  useEffect(() => {
    const fetchData = async () => {
      try {
        const servicesRes = await api.get<any>('/services?limit=100', true);
        const servicesData = servicesRes?.data || servicesRes?.data?.data || [];
        const list = Array.isArray(servicesData) ? servicesData : [];
        setServices(list);
      } catch (err) {
        console.error('Services error:', err);
        setServices([]);
      }

      try {
        const roomsRes = await roomsApi.findAvailable(undefined, 50);
        const roomsData = roomsRes?.data;
        setRooms(Array.isArray(roomsData) ? (roomsData as Room[]) : []);
      } catch (err) {
        console.error('Rooms error:', err);
        setRooms([]);
      }

      try {
        const usersRes = await usersService.getAll({ limit: 100, status: 'ACTIVE' });
        setDoctors(usersRes.users || []);
      } catch (err) {
        console.error('Users error:', err);
        setDoctors([]);
      }
    };
    fetchData();
  }, []);

  const [showClientSearch, setShowClientSearch] = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [filteredClients, setFilteredClients] = useState<Client[]>([]);
  const debouncedClientSearch = useDebounce(clientSearch, 300);

  useEffect(() => {
    const q = debouncedClientSearch.trim();
    if (q.length < 2) {
      setFilteredClients([]);
      return;
    }
    let cancelled = false;
    // Backend /clients/search telefonni to'liq raqam sifatida normalizatsiya qiladi
    let query: { phone?: string; full_name?: string; limit: number };
    if (isPhoneQuery(q)) {
      const phone = completePhoneOrNull(q);
      if (!phone) { setFilteredClients([]); return; }
      query = { phone, limit: 10 };
    } else {
      query = { full_name: q, limit: 10 };
    }
    clientsApi.search(query)
      .then(res => {
        if (cancelled) return;
        setFilteredClients(Array.isArray(res.data) ? res.data : []);
        setShowClientSearch(true);
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Search error:', err);
        setFilteredClients([]);
      });
    return () => { cancelled = true; };
  }, [debouncedClientSearch]);

  return (
    <BaseModal
      title={visit?.id ? 'Tashrifni tahrirlash' : 'Yangi tashrif'}
      onClose={onClose}
      size="lg"
      scrollable
      footer={
        <>
          <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-border rounded-xl text-sm hover:bg-muted transition-colors">
            Bekor qilish
          </button>
          <button
            type="button"
            onClick={() => {
              if (!form.doctor_id) { toast.error('Iltimos, shifokor tanlang'); return; }
              if (!form.visit_date) { toast.error('Sanani kiriting'); return; }
              // Lokal vaqtni to'g'ri UTC ga o'tkazish (10:00 Toshkent → 05:00Z)
              const dateTime = new Date(`${form.visit_date}T${form.visit_time || '00:00'}`).toISOString();
              onSave({
                client_id: form.client_id,
                doctor_id: form.doctor_id,
                room_id: form.room_id,
                service_ids: form.service_ids.length > 0 ? form.service_ids : undefined,
                visit_date: dateTime,
                description: form.description || undefined,
                status: form.status as 'SCHEDULED' | 'IN_PROGRESS',
              }, isEdit ? 'update' : 'create');
            }}
            disabled={!form.client_id || !form.doctor_id || isLoading}
            className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl text-sm hover:bg-blue-700 transition-colors font-medium disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {isLoading && <Loader2 size={16} className="animate-spin" />}
            Saqlash
          </button>
        </>
      }
    >
      <div>
              <label htmlFor="client-input" className="text-sm font-medium mb-1 block">Bemor *</label>
              <div className="relative">
                <input
                  id="client-input"
                  type="text"
                  value={selectedClient?.full_name ?? clientSearch}
                  onChange={e => {
                    setClientSearch(e.target.value);
                    setSelectedClient(null);
                    setForm({ ...form, client_id: 0 });
                  }}
                  onFocus={() => clientSearch.length >= 2 && setShowClientSearch(true)}
                  disabled={isEdit}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                  placeholder="Bemor ismi yoki to'liq telefon raqami..."
                />
                {showClientSearch && filteredClients.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-popover border border-border rounded-xl shadow-lg max-h-48 overflow-y-auto">
                    {filteredClients.map(client => (
                      <button
                        key={client.id}
                        type="button"
                        onClick={() => {
                          setForm({ ...form, client_id: client.id });
                          setSelectedClient({ id: client.id, full_name: client.full_name });
                          setClientSearch(client.full_name ?? '');
                          setShowClientSearch(false);
                        }}
                        className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        <div className="font-medium">{client.full_name ?? '—'}</div>
                        <div className="text-xs text-muted-foreground">{client.phone ?? '—'}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
<div className="flex gap-2">
              <div className="flex-1">
                <label htmlFor="date-input" className="text-sm font-medium mb-1 block">Sana *</label>
                <input
                  id="date-input"
                  type="date"
                  value={form.visit_date}
                  onChange={e => setForm({ ...form, visit_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="flex-1">
                <label htmlFor="time-input" className="text-sm font-medium mb-1 block">Vaqt</label>
                <input
                  id="time-input"
                  type="time"
                  value={form.visit_time || ''}
                  onChange={e => setForm({ ...form, visit_time: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            {/* Tahrirlashda faqat shifokor, sana va izoh o'zgaradi (PATCH /visits/:id).
                Holat — jadvaldagi/tafsilotlardagi holat tugmalari orqali. */}
            {!isEdit && (
            <div>
              <label htmlFor="status-select" className="text-sm font-medium mb-1 block">Holat</label>
              <select
                id="status-select"
                value={form.status}
                onChange={e => setForm({ ...form, status: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {(['SCHEDULED', 'IN_PROGRESS'] as const).map(s => (
                  <option key={s} value={s}>{getStatusLabel(s)}</option>
                ))}
              </select>
            </div>
            )}
            <div>
              <label htmlFor="doctor-select" className="text-sm font-medium mb-1 block">Shifokor / hamshira</label>
              <select
                id="doctor-select"
                value={form.doctor_id || ''}
                onChange={e => setForm({ ...form, doctor_id: e.target.value ? Number(e.target.value) : undefined })}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Tanlanmagan</option>
                {doctors.filter(d => d.role && (d.role.name === 'Doctor' || d.role.name === 'Nurse')).map(doc => (
                  <option key={doc.id} value={doc.id}>
                    {doc.fullName || doc.login || 'N/A'}{doc.role?.name === 'Nurse' ? ' (Hamshira)' : ''}
                  </option>
                ))}
              </select>
            </div>
            {!isEdit && (<>
            <div>
              <label htmlFor="room-select" className="text-sm font-medium mb-1 block">Xona</label>
              <select
                id="room-select"
                value={form.room_id || ''}
                onChange={e => setForm({ ...form, room_id: e.target.value ? Number(e.target.value) : undefined })}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Tanlanmagan</option>
                {rooms.map(room => (
                  <option key={room.id} value={room.id}>{room.name} ({room.room_number})</option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label htmlFor="services-select" className="text-sm font-medium mb-1 block">Xizmatlar</label>
              <select
                id="services-select"
                value={form.service_ids[0] || ''}
                onChange={e => {
                  setForm({ ...form, service_ids: e.target.value ? [Number(e.target.value)] : [] });
                }}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Tanlanmagan</option>
                {services.map(service => (
                  <option key={service.id} value={service.id}>
                    {service.name} ({formatCurrency(service.price)})
                  </option>
                ))}
              </select>
            </div>
            </>)}
            <div>
              <label htmlFor="description-textarea" className="text-sm font-medium mb-1 block">Izoh</label>
              <textarea
                id="description-textarea"
                value={form.description || ''}
                onChange={e => setForm({ ...form, description: e.target.value })}
                rows={3}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                placeholder="Qo'shimcha ma'lumot..."
              />
            </div>
    </BaseModal>
  );
}

// ─── To'lov modal ────────────────────────────────────────────────────────────
function PayInModal({
  visit,
  onClose,
  onPaid,
}: {
  visit: Visit;
  onClose: () => void;
  onPaid: () => void;
}) {
  // Bekor qilingan / kelinmagan visit qarz hisoblanmaydi (backend balansga ham qo'shmaydi)
  const debt = ['CANCELLED', 'NO_SHOW'].includes(visit.status) ? 0 : Number(visit.debt_amount ?? 0);
  const [amount, setAmount] = useState<number | ''>(Math.max(0, Math.round(debt)));
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const handlePay = async () => {
    if (saving) return;
    const amt = Number(amount);
    if (!amt || amt <= 0 || !Number.isInteger(amt)) { toast.error('Summa butun son bo\'lishi kerak'); return; }
    if (amt > debt) { toast.error(`Summa qarzdan oshmasligi kerak: ${formatCurrency(debt)}`); return; }
    try {
      setSaving(true);
      await visitsApi.createPayment(visit.id, { amount: amt, description: description || undefined });
      toast.success(`${formatCurrency(amt)} qabul qilindi`);
      onPaid();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Mijoz avansi (balance > 0) bo'lsa — avansdan to'lash
  const [advance, setAdvance] = useState(0);
  useEffect(() => {
    if (!visit.client?.id) return;
    let cancelled = false;
    clientsApi.getBalance(visit.client.id)
      .then(res => { if (!cancelled) setAdvance(Math.max(0, Number(res.data?.balance ?? 0))); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [visit.client?.id]);

  const handleApplyAdvance = async () => {
    if (saving || !visit.client?.id) return;
    const amt = Math.min(advance, debt, Number(amount) || debt);
    if (amt <= 0) return;
    try {
      setSaving(true);
      await paymentsApi.applyAdvance({ client_id: visit.client.id, visit_id: visit.id, amount: Math.round(amt) });
      toast.success(`Avansdan ${formatCurrency(amt)} yo'naltirildi`);
      onPaid();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      title="To'lov qabul qilish"
      onClose={onClose}
      size="sm"
      zIndex="z-[60]"
      footer={
        <>
          <button onClick={onClose} disabled={saving} className="flex-1 py-2.5 border border-border rounded-xl text-sm hover:bg-muted transition-colors disabled:opacity-50">
            Bekor
          </button>
          <button onClick={handlePay} disabled={saving || !amount || Number(amount) <= 0} className="flex-1 py-2.5 bg-green-600 text-white rounded-xl text-sm hover:bg-green-700 font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <CreditCard size={14} />}
            Qabul qilish
          </button>
        </>
      }
    >
      <p className="text-sm font-medium text-muted-foreground -mt-2">{visit.client?.full_name}</p>
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="bg-muted/40 rounded-xl p-2">
          <div className="font-semibold text-foreground">{formatNumber(Number(visit.total_amount))}</div>
          <div className="text-muted-foreground">Jami</div>
        </div>
        <div className="bg-green-50 dark:bg-green-900/20 rounded-xl p-2">
          <div className="font-semibold text-green-600">{formatNumber(Number(visit.paid_amount))}</div>
          <div className="text-muted-foreground">To'langan</div>
        </div>
        <div className="bg-red-50 dark:bg-red-900/20 rounded-xl p-2">
          <div className="font-semibold text-red-600">{formatNumber(debt)}</div>
          <div className="text-muted-foreground">Qarz</div>
        </div>
      </div>
      <div>
        <label className="text-sm font-medium mb-1 block">Summa (so'm) *</label>
        <MoneyInput value={amount} onChange={setAmount}
          className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="0" autoFocus />
        <div className="flex gap-2 mt-2">
          {[0.5, 1].map(ratio => (
            <button key={ratio} type="button" onClick={() => setAmount(Math.round(debt * ratio))}
              className="px-2.5 py-1 text-xs border border-border rounded-lg hover:bg-muted transition-colors">
              {ratio === 1 ? "To'liq" : '50%'}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="text-sm font-medium mb-1 block">Izoh</label>
        <input type="text" value={description} onChange={e => setDescription(e.target.value)}
          className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Naqd / Karta / O'tkazma..." />
      </div>
      {advance > 0 && debt > 0 && (
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-xl text-xs">
          <span>Mijoz avansi: <strong>{formatCurrency(advance)}</strong></span>
          <button type="button" onClick={handleApplyAdvance} disabled={saving}
            className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50">
            Avansdan to'lash ({formatCurrency(Math.min(advance, debt, Number(amount) || debt))})
          </button>
        </div>
      )}
    </BaseModal>
  );
}

// ─── Visit detail panel ───────────────────────────────────────────────────────
function VisitDetailPanel({
  visitId,
  onClose,
  onUpdated,
}: {
  visitId: number;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [visit, setVisit] = useState<Visit | null>(null);
  const [loading, setLoading] = useState(true);
  const [showPayModal, setShowPayModal] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { canUpdate } = usePermissions('visit');
  const { canCreate: canCreatePayment } = usePermissions('payment');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await visitsApi.findOne(visitId);
      if (res.success) setVisit(res.data);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Tashrif ma\'lumotlarini yuklab bo\'lmadi'));
    } finally {
      setLoading(false);
    }
  }, [visitId]);

  useEffect(() => { load(); }, [load]);

  const handleStatusChange = async (newStatus: string) => {
    if (!visit) return;
    try {
      setStatusLoading(true);
      await visitsApi.updateStatus(visit.id, { status: newStatus as UpdateVisitStatusDto['status'] });
      toast.success(`Holat: ${getStatusLabel(newStatus)}`);
      await load();
      onUpdated();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setStatusLoading(false);
    }
  };

  const handleComplete = async () => {
    if (!visit) return;
    try {
      setStatusLoading(true);
      await visitsApi.complete(visit.id);
      toast.success('Tashrif yakunlandi');
      await load();
      onUpdated();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setStatusLoading(false);
    }
  };

  // Mavjud tashrifga xizmat qo'shish (faqat SCHEDULED / IN_PROGRESS)
  const [serviceOptions, setServiceOptions] = useState<Service[]>([]);
  const [newServiceId, setNewServiceId] = useState<string>('');
  const [newServiceQty, setNewServiceQty] = useState<string>('1');
  const [addingService, setAddingService] = useState(false);

  useEffect(() => {
    if (!canUpdate) return;
    api.get<any>('/services?limit=100', true)
      .then((res) => {
        const list = Array.isArray(res?.data) ? res.data : [];
        // Faqat faol xizmatlar — backend nofaol xizmatni rad etadi
        setServiceOptions(list.filter((s: any) => !s.status || s.status === 'ACTIVE'));
      })
      .catch(() => setServiceOptions([]));
  }, [canUpdate]);

  const handleAddService = async () => {
    if (!visit || !newServiceId) return;
    const qty = parseInt(newServiceQty, 10);
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
      toast.error("Soni 1 dan 100 gacha bo'lishi kerak");
      return;
    }
    try {
      setAddingService(true);
      await visitsApi.addService(visit.id, { service_id: Number(newServiceId), quantity: qty });
      toast.success("Xizmat qo'shildi");
      setNewServiceId('');
      setNewServiceQty('1');
      await load();
      onUpdated();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setAddingService(false);
    }
  };

  // Bekor qilingan / kelinmagan visit: to'langan pul avansga o'tgan — mijozga qaytarish
  const [showRefund, setShowRefund] = useState(false);
  const [refundMax, setRefundMax] = useState<number | null>(null);
  const [refundAmount, setRefundAmount] = useState<number | ''>('');
  const [refundNote, setRefundNote] = useState('');
  const [refunding, setRefunding] = useState(false);

  const openRefund = async () => {
    if (!visit) return;
    const visitPaid = Number(visit.paid_amount ?? 0);
    let max = visitPaid;
    try {
      // Backend ham tekshiradi: qaytarish mijozning joriy avansidan oshmasin
      const res = await clientsApi.getBalance(visit.client_id);
      const balance = Number(res?.data?.balance ?? 0);
      max = Math.min(visitPaid, Math.max(balance, 0));
    } catch {
      // balansni o'qish huquqi bo'lmasa — chegarani backend aytadi
    }
    setRefundMax(max);
    setRefundAmount(max > 0 ? max : '');
    setRefundNote('');
    setShowRefund(true);
  };

  const handleRefund = async () => {
    if (!visit || refunding) return;
    const amount = Number(refundAmount);
    if (!Number.isInteger(amount) || amount < 1) {
      toast.error("Qaytarish summasini kiriting");
      return;
    }
    if (refundMax !== null && amount > refundMax) {
      toast.error(`Ko'pi bilan ${formatCurrency(refundMax)} qaytarish mumkin`);
      return;
    }
    try {
      setRefunding(true);
      await paymentsApi.createPayment({
        payment_type: 'OUTCOME',
        amount,
        visit_id: visit.id,
        description: refundNote.trim() || `Bekor qilingan tashrif #${visit.id} — mijozga qaytarildi`,
      });
      toast.success(`${formatCurrency(amount)} mijozga qaytarildi`);
      setShowRefund(false);
      await load();
      onUpdated();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setRefunding(false);
    }
  };

  const handleRemoveService = async (visitServiceId: number) => {
    if (!visit) return;
    try {
      setStatusLoading(true);
      await visitsApi.removeService(visit.id, visitServiceId);
      toast.success('Xizmat olib tashlandi');
      await load();
      onUpdated();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setStatusLoading(false);
    }
  };

  const debt = visit && !['CANCELLED', 'NO_SHOW'].includes(visit.status) ? Number(visit.debt_amount ?? 0) : 0;
  const paid = visit ? Number(visit.paid_amount ?? 0) : 0;
  const total = visit ? Number(visit.total_amount ?? 0) : 0;
  const paidPct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  // IN_PROGRESS → COMPLETED "Yakunlash" tugmasi (PUT /complete) orqali
  const nextStatuses = visit
    ? getNextStatuses(visit).filter(s => !(visit.status === 'IN_PROGRESS' && s === 'COMPLETED'))
    : [];
  const canEditServices = !!visit && canUpdate && ['SCHEDULED', 'IN_PROGRESS'].includes(visit.status);

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/40 z-40" onClick={onClose} />

      {/* Panel */}
      <div className="fixed right-0 top-0 h-full w-full max-w-md bg-background border-l border-border shadow-2xl z-50 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <p className="font-semibold text-base">Tashrif tafsilotlari</p>
            {visit && <p className="text-xs text-muted-foreground mt-0.5">#{visit.id}</p>}
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-muted rounded-lg transition-colors"><X size={18} /></button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center h-40">
              <Loader2 size={24} className="animate-spin text-muted-foreground" />
            </div>
          ) : !visit ? (
            <div className="text-center py-10 text-muted-foreground text-sm">Ma'lumot topilmadi</div>
          ) : (
            <>
              {/* Mijoz va shifokor */}
              <div className="bg-muted/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-700 font-semibold text-sm">
                    {visit.client?.full_name?.charAt(0) ?? '?'}
                  </div>
                  <div>
                    <div className="font-medium text-sm">{visit.client?.full_name ?? '—'}</div>
                    <div className="text-xs text-muted-foreground">{visit.client?.phone ?? '—'}</div>
                    {visit.client?.source && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400">
                        {visit.client.source.name}
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-muted-foreground mb-0.5">Shifokor</div>
                    <div className="font-medium flex items-center gap-1"><Stethoscope size={11} />{visit.doctor?.full_name ?? '—'}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground mb-0.5">Sana</div>
                    <div className="font-medium flex items-center gap-1">
                      <Clock size={11} />
                      {formatDateTime(visit.visit_date)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Holat</span>
                  <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${getStatusColor(visit.status)}`}>
                    {getStatusLabel(visit.status)}
                  </span>
                </div>
              </div>

              {/* Holat o'zgartirish */}
              {canUpdate && (nextStatuses.length > 0 || visit.status === 'IN_PROGRESS') && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Holat o'zgartirish</p>
                  <div className="flex flex-wrap gap-2">
                    {visit.status === 'IN_PROGRESS' && (
                      <button
                        onClick={handleComplete}
                        disabled={statusLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700 transition-colors disabled:opacity-50"
                      >
                        <CheckCircle size={12} />
                        Yakunlash
                      </button>
                    )}
                    {nextStatuses.map(s => (
                      <button
                        key={s}
                        onClick={() => s === 'CANCELLED' ? setConfirmCancel(true) : handleStatusChange(s)}
                        disabled={statusLoading}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 ${getStatusColor(s)}`}
                      >
                        {getStatusLabel(s)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Xizmatlar */}
              {((visit.visit_services?.length ?? 0) > 0 || canEditServices) && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-2">Xizmatlar</p>
                  {(visit.visit_services?.length ?? 0) === 0 && (
                    <p className="text-xs text-muted-foreground mb-2">Hali xizmat qo'shilmagan</p>
                  )}
                  <div className="space-y-1.5">
                    {visit.visit_services!.map(s => (
                      <div key={s.id} className="flex items-center justify-between py-1.5 px-3 bg-muted/30 rounded-lg text-xs">
                        <span className="font-medium">{s.service?.name ?? '—'}</span>
                        <span className="flex items-center gap-2">
                          <span className="text-muted-foreground">{Number(s.quantity) > 1 && `${s.quantity}x `}{formatCurrency(Number(s.total))}</span>
                          {canEditServices && (
                            <button
                              type="button"
                              title="Xizmatni olib tashlash"
                              onClick={() => handleRemoveService(s.id)}
                              disabled={statusLoading}
                              className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500 disabled:opacity-50"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                  {canEditServices && (
                    <div className="flex items-center gap-2 mt-2">
                      <select
                        aria-label="Qo'shiladigan xizmat"
                        value={newServiceId}
                        onChange={(e) => setNewServiceId(e.target.value)}
                        disabled={addingService}
                        className="flex-1 min-w-0 px-2 py-1.5 border border-border rounded-lg text-xs bg-background"
                      >
                        <option value="">Xizmat tanlang...</option>
                        {serviceOptions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} — {formatCurrency(Number(s.price))}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        aria-label="Soni"
                        title="Soni"
                        min={1}
                        max={100}
                        value={newServiceQty}
                        onChange={(e) => setNewServiceQty(e.target.value)}
                        disabled={addingService}
                        className="w-14 px-2 py-1.5 border border-border rounded-lg text-xs bg-background"
                      />
                      <button
                        type="button"
                        onClick={handleAddService}
                        disabled={!newServiceId || addingService}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                      >
                        {addingService ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                        Qo'shish
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Xonalar */}
              {(visit.visit_rooms?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-2">Xonalar</p>
                  {visit.visit_rooms!.map(r => (
                    <div key={r.id} className="flex items-center gap-2 py-1.5 px-3 bg-muted/30 rounded-lg text-xs">
                      <Home size={11} />
                      <span className="font-medium">{r.room?.name ?? '—'}</span>
                      <span className="text-muted-foreground ml-auto">{r.room?.room_number}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Tavsiyachilar */}
              {(visit.visit_referrals?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
                    <Award size={12} />Tavsiyachilar
                  </p>
                  <div className="space-y-1.5">
                    {visit.visit_referrals!.map(vr => (
                      <div key={vr.id} className="flex items-center gap-2 py-1.5 px-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg text-xs">
                        <div className="w-5 h-5 rounded-full bg-amber-200 dark:bg-amber-800 flex items-center justify-center flex-shrink-0">
                          <span className="text-amber-700 dark:text-amber-300 font-semibold text-[9px]">
                            {vr.referral?.full_name?.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <span className="font-medium text-amber-900 dark:text-amber-300">{vr.referral?.full_name}</span>
                        {vr.referral?.phone && (
                          <span className="ml-auto flex items-center gap-1 text-muted-foreground">
                            <Phone size={10} />
                            {vr.referral.phone}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Moliyaviy holat */}
              <div className="border border-border rounded-xl p-4 space-y-3">
                <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5"><DollarSign size={13} />Moliyaviy holat</p>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div>
                    <div className="text-base font-bold text-foreground">{formatNumber(total)}</div>
                    <div className="text-muted-foreground">Jami</div>
                  </div>
                  <div>
                    <div className="text-base font-bold text-green-600">{formatNumber(paid)}</div>
                    <div className="text-muted-foreground">To'langan</div>
                  </div>
                  <div>
                    <div className={`text-base font-bold ${debt > 0 ? 'text-red-600' : 'text-green-600'}`}>{formatNumber(debt)}</div>
                    <div className="text-muted-foreground">{debt > 0 ? 'Qarz' : 'Qarz yo\'q'}</div>
                  </div>
                </div>
                {total > 0 && !['CANCELLED', 'NO_SHOW'].includes(visit.status) && (
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-muted-foreground">To'lov holati</span>
                      <span className="font-medium">{paidPct}%</span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${paidPct === 100 ? 'bg-green-500' : 'bg-blue-500'}`}
                        style={{ width: `${paidPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Bekor qilingan / kelinmagan: to'lov avansga o'tgan */}
                {['CANCELLED', 'NO_SHOW'].includes(visit.status) && paid > 0 && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-3 text-xs space-y-2">
                    <p className="text-amber-800 dark:text-amber-300">
                      To'langan <span className="font-semibold">{formatCurrency(paid)}</span> mijoz avansiga o'tdi.
                      Uni boshqa tashrifga yo'naltirish yoki mijozga qaytarish mumkin.
                    </p>
                    {canCreatePayment && !showRefund && (
                      <button
                        type="button"
                        onClick={openRefund}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40"
                      >
                        Pulni qaytarish
                      </button>
                    )}
                    {showRefund && (
                      <div className="space-y-2">
                        {refundMax !== null && (
                          <p className="text-muted-foreground">
                            {refundMax > 0
                              ? <>Ko'pi bilan <span className="font-medium text-foreground">{formatCurrency(refundMax)}</span> qaytarish mumkin</>
                              : "Qaytariladigan avans yo'q (mijozning boshqa tashriflarida qarzi bor)"}
                          </p>
                        )}
                        <MoneyInput
                          value={refundAmount}
                          onChange={(v) => setRefundAmount(v)}
                          placeholder="Summa (so'm)"
                          disabled={refunding}
                          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs"
                        />
                        <input
                          type="text"
                          value={refundNote}
                          onChange={(e) => setRefundNote(e.target.value)}
                          placeholder="Izoh (ixtiyoriy)"
                          maxLength={255}
                          disabled={refunding}
                          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={handleRefund}
                            disabled={refunding || !refundAmount || refundMax === 0}
                            className="flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium hover:bg-red-700 disabled:opacity-50"
                          >
                            {refunding && <Loader2 size={12} className="animate-spin" />}
                            Qaytarishni tasdiqlash
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowRefund(false)}
                            disabled={refunding}
                            className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-50"
                          >
                            Yopish
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* To'lovlar tarixi */}
              {(visit.payments?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-2">To'lovlar tarixi</p>
                  <div className="space-y-1.5">
                    {visit.payments!.map(p => (
                      <div key={p.id} className="flex items-center justify-between py-1.5 px-3 bg-muted/30 rounded-lg text-xs">
                        <div>
                          {p.payment_type === 'OUTCOME' ? (
                            <div className="font-medium text-red-600">
                              −{formatCurrency(Number(p.amount))}
                              <span className="ml-1.5 text-[10px] font-normal text-red-500">Qaytarildi</span>
                            </div>
                          ) : (
                            <div className="font-medium">{formatCurrency(Number(p.amount))}</div>
                          )}
                          {p.description && <div className="text-muted-foreground">{p.description}</div>}
                        </div>
                        <div className="text-muted-foreground text-right">
                          {formatDate(p.payment_date)}
                          <div>{formatTime(p.payment_date)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Qarz alert */}
              {debt > 0 && (
                <div className="flex items-start gap-2 px-3 py-2.5 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-600 dark:text-red-400">
                  <AlertCircle size={13} className="mt-0.5 shrink-0" />
                  <span>Mijozda <strong>{formatCurrency(debt)}</strong> qarz mavjud.</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer — to'lov tugmasi */}
        {visit && debt > 0 && canCreatePayment && ['COMPLETED', 'IN_PROGRESS', 'DONE'].includes(visit.status) && (
          <div className="shrink-0 p-4 border-t border-border">
            <button
              onClick={() => setShowPayModal(true)}
              className="w-full py-3 bg-green-600 hover:bg-green-700 text-white rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <CreditCard size={16} />
              To'lov qabul qilish — {formatCurrency(debt)}
            </button>
          </div>
        )}
      </div>

      {/* To'lov modal */}
      {showPayModal && visit && (
        <PayInModal
          visit={visit}
          onClose={() => setShowPayModal(false)}
          onPaid={() => {
            setShowPayModal(false);
            load();
            onUpdated();
          }}
        />
      )}

      <CancelVisitDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        onConfirm={() => { setConfirmCancel(false); handleStatusChange('CANCELLED'); }}
      />
    </>
  );
}

function CancelVisitDialog({ open, onOpenChange, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="z-[70]">
        <AlertDialogHeader>
          <AlertDialogTitle>Tashrifni bekor qilish</AlertDialogTitle>
          <AlertDialogDescription>
            Rostdan ham bu tashrifni bekor qilmoqchimisiz? Bekor qilingan tashrif holatini qayta o'zgartirib bo'lmaydi.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Yo'q</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-red-600 hover:bg-red-700">
            Bekor qilish
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function VisitsPage() {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounce(searchInput.trim(), 400);
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [showModal, setShowModal] = useState(false);
  const [editVisit, setEditVisit] = useState<Partial<Visit> | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [detailVisitId, setDetailVisitId] = useState<number | null>(null);
  const [pendingCancelId, setPendingCancelId] = useState<number | null>(null);
  const { canCreate, canUpdate } = usePermissions('visit');

  // Kalendar (hafta) holati
  const [weekStart, setWeekStart] = useState<Date>(() => startOfWeek(new Date()));
  const [weekVisits, setWeekVisits] = useState<Visit[]>([]);
  const [weekLoading, setWeekLoading] = useState(false);
  const listRequestId = useRef(0);
  const weekRequestId = useRef(0);

  const fetchVisits = useCallback(async () => {
    const requestId = ++listRequestId.current;
    try {
      setLoading(true);
      setError(null);
      const res = await visitsApi.findMany({
        page,
        limit: 20,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: search || undefined,
      });
      if (requestId !== listRequestId.current) return;
      if (res && res.success !== false && Array.isArray(res.data)) {
        setVisits(res.data);
        if (res.pagination) {
          setTotalPages(res.pagination.totalPages);
          setTotal(res.pagination.total);
        }
      } else {
        setError((res as any)?.message || 'Xatolik yuz berdi');
        setVisits([]);
      }
    } catch (err: any) {
      if (requestId !== listRequestId.current) return;
      setError(getErrorMessage(err));
      setVisits([]);
    } finally {
      if (requestId === listRequestId.current) setLoading(false);
    }
  }, [page, statusFilter, search]);

  const fetchWeekVisits = useCallback(async () => {
    const requestId = ++weekRequestId.current;
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    try {
      setWeekLoading(true);
      // Backend YYYY-MM-DD ni Asia/Tashkent lokal kun sifatida talqin qiladi
      const res = await visitsApi.findMany({
        page: 1,
        limit: 100,
        date_from: toLocalDateStr(weekStart),
        date_to: toLocalDateStr(weekEnd),
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: search || undefined,
        sortBy: 'visit_date',
        sortOrder: 'asc',
      });
      if (requestId !== weekRequestId.current) return;
      setWeekVisits(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      if (requestId !== weekRequestId.current) return;
      toast.error(getErrorMessage(err, 'Haftalik tashriflarni yuklab bo\'lmadi'));
      setWeekVisits([]);
    } finally {
      if (requestId === weekRequestId.current) setWeekLoading(false);
    }
  }, [weekStart, statusFilter, search]);

  // Qidiruv o'zgarganda birinchi sahifaga qaytish
  useEffect(() => { setPage(1); }, [search]);

  useEffect(() => {
    if (viewMode === 'list') fetchVisits();
  }, [fetchVisits, viewMode]);

  useEffect(() => {
    if (viewMode === 'calendar') fetchWeekVisits();
  }, [fetchWeekVisits, viewMode]);

  const refresh = () => {
    if (viewMode === 'calendar') fetchWeekVisits();
    else fetchVisits();
  };

  const handleSave = async (dto: CreateVisitDto, action?: string) => {
    if (actionLoading) return;
    try {
      setActionLoading(true);
      if (editVisit?.id && action === 'update') {
        // Backend PATCH /visits/:id faqat shu maydonlarni qabul qiladi
        await visitsApi.update(editVisit.id, {
          doctor_id: dto.doctor_id,
          visit_date: dto.visit_date,
          description: dto.description,
        });
        toast.success('Tashrif muvaffaqiyatli yangilandi');
      } else {
        await visitsApi.create(dto);
        toast.success('Tashrif muvaffaqiyatli yaratildi');
      }
      setShowModal(false);
      setEditVisit(null);
      refresh();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleStatusChange = async (visitId: number, newStatus: string) => {
    try {
      setActionLoading(true);
      const dto: UpdateVisitStatusDto = { status: newStatus as UpdateVisitStatusDto['status'] };
      await visitsApi.updateStatus(visitId, dto);
      toast.success(`Tashrif holati "${getStatusLabel(newStatus)}" ga o'zgartirildi`);
      refresh();
    } catch (err: any) {
      toast.error(getErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    try {
      setExporting(true);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekEnd.getDate() + 6);
      const { blob, filename } = await visitsApi.exportExcel({
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: search || undefined,
        // Kalendar ko'rinishida — joriy hafta
        date_from: viewMode === 'calendar' ? toLocalDateStr(weekStart) : undefined,
        date_to: viewMode === 'calendar' ? toLocalDateStr(weekEnd) : undefined,
      });
      saveBlob(blob, filename || `tashriflar-${toLocalDateStr(new Date())}.xlsx`);
      toast.success('Excel fayli yuklandi');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Eksportda xatolik yuz berdi'));
    } finally {
      setExporting(false);
    }
  };

  const onInlineStatusSelect = (visit: Visit, newStatus: string) => {
    if (newStatus === visit.status) return;
    if (newStatus === 'CANCELLED') {
      setPendingCancelId(visit.id);
      return;
    }
    handleStatusChange(visit.id, newStatus);
  };

  // Kalendar kunlari (Dushanbadan boshlab, lokal sana)
  const todayStr = toLocalDateStr(new Date());
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
  const weekEndDate = weekDays[6];
  // Ikkala sana ham to'liq YYYY-MM-DD (jadvaldagi sanalar bilan bir xil; "12-07" kabi oy-kun chalkashligi yo'q)
  const weekLabel = `${toLocalDateStr(weekStart)} — ${toLocalDateStr(weekEndDate)}`;
  const shiftWeek = (delta: number) => {
    setWeekStart(prev => {
      const d = new Date(prev);
      d.setDate(d.getDate() + delta * 7);
      return d;
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            placeholder="Bemor ismi yoki telefoni bo'yicha qidirish..."
            className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-border bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="flex gap-2">
          <div className="flex border border-border rounded-xl overflow-hidden bg-white dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              title="Ro'yxat"
              className={`px-3 py-2 flex items-center gap-1.5 text-sm transition-colors ${viewMode === 'list' ? 'bg-blue-600 text-white' : 'text-muted-foreground hover:bg-muted'}`}
            >
              <List size={16} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              title="Haftalik kalendar"
              className={`px-3 py-2 flex items-center gap-1.5 text-sm transition-colors ${viewMode === 'calendar' ? 'bg-blue-600 text-white' : 'text-muted-foreground hover:bg-muted'}`}
            >
              <Calendar size={16} />
            </button>
          </div>
          <select
            value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
            className="px-3 py-2.5 rounded-xl border border-border bg-white dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Barcha holat</option>
            {statusOptions.map(s => (
              <option key={s} value={s}>{getStatusLabel(s)}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="px-4 py-2.5 rounded-xl bg-green-600 text-white text-sm hover:bg-green-700 transition-colors flex items-center gap-2 font-medium disabled:opacity-50"
          >
            <Download size={16} />
            <span className="hidden sm:inline">Excel</span>
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => { setEditVisit(null); setShowModal(true); }}
              className="px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm hover:bg-blue-700 transition-colors flex items-center gap-2 font-medium"
            >
              <Plus size={16} />
              <span className="hidden sm:inline">Yangi tashrif</span>
            </button>
          )}
        </div>
      </div>

      {/* Holat bo'yicha tezkor filtr (sonlar faqat backend jami bo'yicha ko'rsatiladi) */}
      <div className="flex flex-wrap items-center gap-2">
        {statusOptions.map(s => (
          <button
            key={s}
            type="button"
            onClick={() => { setStatusFilter(statusFilter === s ? 'all' : s); setPage(1); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors border ${
              statusFilter === s ? 'border-transparent ' + getStatusColor(s) : 'border-border bg-white dark:bg-slate-800 text-muted-foreground hover:bg-muted'
            }`}
          >
            <span>{getStatusLabel(s)}</span>
            {statusFilter === s && viewMode === 'list' && <span className="font-medium">({total})</span>}
          </button>
        ))}
        {viewMode === 'list' && (
          <span className="text-xs text-muted-foreground ml-auto">Jami: {total} ta</span>
        )}
      </div>

      {viewMode === 'calendar' ? (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-border shadow-sm p-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold">{weekLabel}</h3>
              {weekLoading && <Loader2 size={14} className="animate-spin text-muted-foreground" />}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => shiftWeek(-1)}
                className="p-1.5 hover:bg-muted rounded-lg transition-colors"
                title="Oldingi hafta"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => setWeekStart(startOfWeek(new Date()))}
                className="px-2.5 py-1 text-xs border border-border hover:bg-muted rounded-lg transition-colors"
              >
                Bugun
              </button>
              <button
                type="button"
                onClick={() => shiftWeek(1)}
                className="p-1.5 hover:bg-muted rounded-lg transition-colors"
                title="Keyingi hafta"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-2 mb-2">
            {['Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha', 'Ya'].map(d => (
              <div key={d} className="text-center text-xs font-medium text-muted-foreground py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-2">
            {weekDays.map(date => {
              const dateStr = toLocalDateStr(date);
              const dayVisits = weekVisits.filter(v => v.visit_date && toLocalDateStr(new Date(v.visit_date)) === dateStr);
              const isToday = dateStr === todayStr;
              return (
                <div
                  key={dateStr}
                  className={`border border-border rounded-xl p-2 min-h-[80px] ${
                    isToday ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-300' : 'bg-white dark:bg-slate-800'
                  }`}
                >
                  <div className={`text-xs font-semibold mb-1 ${isToday ? 'text-blue-600' : 'text-muted-foreground'}`}>
                    {date.getDate()}
                  </div>
                  <div className="space-y-0.5">
                    {dayVisits.slice(0, 3).map(v => (
                      <button
                        type="button"
                        key={v.id}
                        onClick={() => setDetailVisitId(v.id)}
                        title={`${formatTime(v.visit_date)} · ${v.client?.full_name ?? ''}`}
                        className={`block w-full text-left text-xs px-1 py-0.5 rounded ${getStatusColor(v.status)} truncate`}
                      >
                        {formatTime(v.visit_date)} {v.client?.full_name?.split(' ')[0]}
                      </button>
                    ))}
                    {dayVisits.length > 3 && (
                      <div className="text-xs text-muted-foreground">+{dayVisits.length - 3} ta</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {weekVisits.length >= 100 && (
            <p className="text-xs text-muted-foreground mt-3">Haftada 100 tadan ortiq tashrif bor — faqat birinchi 100 tasi ko'rsatildi.</p>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-border shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={24} className="animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-12">
              <p className="text-red-500 mb-2">{error}</p>
              <button
                type="button"
                onClick={fetchVisits}
                className="px-4 py-2 bg-blue-600 text-white rounded-xl text-sm"
              >
                Qayta urinish
              </button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Bemor</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Shifokor</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Sana</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Xizmatlar</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Summa</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Holat</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">Amallar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visits.map(visit => {
                      const next = getNextStatuses(visit);
                      return (
                      <tr
                        key={visit.id}
                        className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-700 text-xs font-semibold">
                              {visit.client?.full_name?.charAt(0)}
                            </div>
                            <div>
                              <div className="font-medium text-foreground">
                                {visit.client?.full_name || '—'}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {visit.client?.phone || '—'}
                              </div>
                              {visit.client?.source && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400">
                                  {visit.client.source.name}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground text-xs">
                          {visit.doctor?.full_name || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-foreground text-xs">
                            {formatDate(visit.visit_date)}
                          </div>
                          <div className="flex items-center gap-1 text-muted-foreground text-xs mt-0.5">
                            <Clock size={11} />
                            {formatTime(visit.visit_date)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {visit.visit_services && visit.visit_services.length > 0 && visit.visit_services.slice(0, 1).map(s => (
                              <span
                                key={s.id}
                                className="px-1.5 py-0.5 bg-muted rounded text-xs"
                              >
                                {s.service?.name || '—'}
                              </span>
                            ))}
                            {(visit.visit_services?.length || 0) > 1 && (
                              <span className="px-1.5 py-0.5 bg-muted rounded text-xs">
                                +{(visit.visit_services?.length || 0) - 1}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-foreground text-xs font-medium">
                            {formatCurrency(visit.total_amount ?? 0)}
                          </div>
                          {(visit.debt_amount ?? 0) > 0 && !['CANCELLED', 'NO_SHOW'].includes(visit.status) && (
                            <div className="text-red-500 text-xs">
                              Qarz: {formatCurrency(visit.debt_amount ?? 0)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {canUpdate && next.length > 0 ? (
                            <select
                              value={visit.status}
                              onChange={e => onInlineStatusSelect(visit, e.target.value)}
                              disabled={actionLoading}
                              className="px-2 py-1 rounded-lg text-xs border border-border bg-background text-foreground font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 cursor-pointer"
                            >
                              <option value={visit.status}>{getStatusLabel(visit.status)}</option>
                              {next.map(s => (
                                <option key={s} value={s}>→ {getStatusLabel(s)}</option>
                              ))}
                            </select>
                          ) : (
                            <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${getStatusColor(visit.status)}`}>
                              {getStatusLabel(visit.status)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Ko'rish"
                              onClick={() => setDetailVisitId(visit.id)}
                              className="p-1.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg text-blue-600 transition-colors"
                            >
                              <Eye size={14} />
                            </button>
                            {canUpdate && (
                              <button
                                type="button"
                                title="Tahrirlash"
                                onClick={() => { setEditVisit(visit); setShowModal(true); }}
                                className="p-1.5 hover:bg-muted rounded-lg text-muted-foreground transition-colors"
                              >
                                <Edit size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                    {visits.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                          Tashriflar topilmadi
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="border-t border-border px-4 py-3">
                  <PaginationBar
                    page={page}
                    totalPages={totalPages}
                    total={total}
                    limit={20}
                    onPageChange={setPage}
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}

      {showModal && (
        <VisitModal
          visit={editVisit}
          onClose={() => { setShowModal(false); setEditVisit(null); }}
          onSave={handleSave}
          isLoading={actionLoading}
        />
      )}

      {detailVisitId && (
        <VisitDetailPanel
          visitId={detailVisitId}
          onClose={() => setDetailVisitId(null)}
          onUpdated={refresh}
        />
      )}

      <CancelVisitDialog
        open={pendingCancelId !== null}
        onOpenChange={open => !open && setPendingCancelId(null)}
        onConfirm={() => {
          const id = pendingCancelId;
          setPendingCancelId(null);
          if (id) handleStatusChange(id, 'CANCELLED');
        }}
      />
    </div>
  );
}
