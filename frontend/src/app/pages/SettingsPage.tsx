import { useState, useEffect, useRef } from 'react';
import { Save, Building2, User, Bell, Loader2, Eye, EyeOff } from 'lucide-react';
import { useAuth, hasPermission } from '../contexts/AuthContext';
import { getErrorMessage } from '../utils/errors';
import { normalizePhone, validatePhone } from '../utils/phone';
import { clinicSettingsApi, ClinicSettings } from '../api/clinic-settings.service';
import { toast } from 'sonner';
import { validatePassword } from '../utils/password';

type Tab = 'profile' | 'clinic' | 'notifications';

const tabs = [
  { id: 'profile' as Tab, label: 'Profil', icon: <User size={16} /> },
  { id: 'clinic' as Tab, label: 'Klinika', icon: <Building2 size={16} /> },
  { id: 'notifications' as Tab, label: 'Bildirishnomalar', icon: <Bell size={16} /> },
];

function FormField({ label, type = 'text', value, onChange, placeholder, disabled }: {
  label: string; type?: string; value: string;
  onChange: (v: string) => void; placeholder?: string; disabled?: boolean;
}) {
  return (
    <div>
      <label className="text-sm font-medium mb-1 block text-foreground">{label}</label>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
      />
    </div>
  );
}

function Toggle({ label, desc, checked, onChange }: {
  label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-border last:border-0">
      <div>
        <div className="text-sm font-medium text-foreground">{label}</div>
        {desc && <div className="text-xs text-muted-foreground mt-0.5">{desc}</div>}
      </div>
      <button onClick={() => onChange(!checked)}
        className={`relative inline-flex items-center w-11 h-6 rounded-full transition-colors ${checked ? 'bg-blue-600' : 'bg-gray-300 dark:bg-slate-600'}`}>
        <span className={`inline-block w-4 h-4 bg-white rounded-full shadow transform transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
      </button>
    </div>
  );
}

export function SettingsPage() {
  const [activeTab, setActiveTab] = useState<Tab>('profile');
  const [isSaving, setIsSaving] = useState(false);
  const { currentUser, updateProfile, changePassword } = useAuth();
  // Klinika tabi faqat settings:update ruxsati borlarga
  const canEditClinic = hasPermission(currentUser, 'settings', 'update');
  const visibleTabs = tabs.filter(t => t.id !== 'clinic' || canEditClinic);

  // Profile form state
  const [profileForm, setProfileForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    login: '',
    role: '',
  });

  // Password change form
  const [passwordForm, setPasswordForm] = useState({
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPasswords, setShowPasswords] = useState({
    old: false,
    new: false,
    confirm: false,
  });

  // Clinic form
  const [clinicForm, setClinicForm] = useState({
    name: '', address: '', phone: '', email: '',
    work_start: '08:00', work_end: '18:00',
    website: '', tin: '',
  });
  const [clinicLoading, setClinicLoading] = useState(false);

  // Notifications
  const [notifications, setNotifications] = useState({
    visitReminder: true,
    newClient: true,
    paymentAlert: true,
    debtAlert: false,
    smsNotif: false,
    emailNotif: true,
  });

  // Current user o'zgarganda profile form yangilash
  const isInitialized = useRef(false);
  useEffect(() => {
    if (currentUser && !isInitialized.current) {
      isInitialized.current = true;
      setProfileForm({
        full_name: currentUser.fullName || '',
        email: currentUser.email || '',
        phone: currentUser.phone || '',
        login: currentUser.login || '',
        role: currentUser.role?.name || '',
      });
    }
  }, [currentUser]);

  // Klinika sozlamalarini yuklash
  useEffect(() => {
    clinicSettingsApi.get().then((res: any) => {
      const d: ClinicSettings = res?.data;
      if (d) {
        setClinicForm({
          name: d.name || '',
          address: d.address || '',
          phone: d.phone || '',
          email: d.email || '',
          work_start: d.work_start || '08:00',
          work_end: d.work_end || '18:00',
          website: d.website || '',
          tin: d.tin || '',
        });
      }
    }).catch(() => {});
  }, []);

  // Profil saqlash
  const handleSave = async () => {
    if (activeTab === 'profile') {
      setIsSaving(true);
      try {
        // Faqat o'zgargan (va bo'sh bo'lmagan) maydonlarni yuborish
        const updateData: { full_name?: string; email?: string; phone?: string } = {};

        const fullName = profileForm.full_name?.trim();
        if (fullName && fullName !== (currentUser?.fullName || '')) {
          updateData.full_name = fullName;
        }
        const email = profileForm.email?.trim();
        if (email && email !== (currentUser?.email || '')) {
          updateData.email = email;
        }
        if (profileForm.phone?.trim()) {
          const phoneError = validatePhone(profileForm.phone);
          if (phoneError) {
            toast.error(phoneError);
            return;
          }
          const phone = normalizePhone(profileForm.phone);
          if (phone !== normalizePhone(currentUser?.phone || '')) {
            updateData.phone = phone;
          }
        }

        const hasProfileChanges = Object.keys(updateData).length > 0;
        const hasPasswordChanges = !!(passwordForm.oldPassword || passwordForm.newPassword || passwordForm.confirmPassword);

        // Parol maydonlari avval tekshiriladi — xato bo'lsa profil ham saqlanmaydi
        if (hasPasswordChanges) {
          if (!passwordForm.oldPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
            toast.error('Parolni o\'zgartirish uchun barcha maydonlarni to\'ldiring');
            return;
          }
          if (passwordForm.newPassword !== passwordForm.confirmPassword) {
            toast.error('Yangi parollar mos kelmadi');
            return;
          }
          const pwError = validatePassword(passwordForm.newPassword);
          if (pwError) {
            toast.error(pwError);
            return;
          }
        }

        if (!hasProfileChanges && !hasPasswordChanges) {
          toast.info('O\'zgarish yo\'q');
          return;
        }

        if (hasProfileChanges) {
          await updateProfile(updateData);
          toast.success('Profil yangilandi');
        }

        if (hasPasswordChanges) {
          await changePassword(passwordForm.oldPassword, passwordForm.newPassword);
          setPasswordForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
          toast.success('Parol muvaffaqiyatli o\'zgartirildi');
        }
      } catch (error: any) {
        console.error('Profile update error:', error);
        toast.error(getErrorMessage(error));
      } finally {
        setIsSaving(false);
      }
    } else if (activeTab === 'clinic') {
      if (!canEditClinic) return;
      if (clinicForm.phone.trim()) {
        const phoneError = validatePhone(clinicForm.phone);
        if (phoneError) {
          toast.error(phoneError);
          return;
        }
      }
      if (clinicForm.work_start && clinicForm.work_end && clinicForm.work_start >= clinicForm.work_end) {
        toast.error("Ish boshlanish vaqti tugash vaqtidan oldin bo'lishi kerak");
        return;
      }
      setClinicLoading(true);
      try {
        const res = await clinicSettingsApi.update({
          name: clinicForm.name,
          tin: clinicForm.tin || undefined,
          address: clinicForm.address || undefined,
          phone: clinicForm.phone || undefined,
          email: clinicForm.email || undefined,
          website: clinicForm.website || undefined,
          work_start: clinicForm.work_start || undefined,
          work_end: clinicForm.work_end || undefined,
        }) as any;
        if (res?.success) {
          toast.success('Klinika sozlamalari saqlandi');
        }
      } catch (e: any) {
        toast.error(getErrorMessage(e));
      } finally {
        setClinicLoading(false);
      }
    } else {
      toast.info('Bu sozlama hozircha ishga tushmagan');
    }
  };

  const renderContent = () => {
    switch (activeTab) {
      case 'profile':
        return (
          <div className="space-y-6">
            {/* Avatar section */}
            <div className="flex items-center gap-4 p-4 bg-muted/30 rounded-xl">
              <div className="w-16 h-16 rounded-full bg-blue-500 flex items-center justify-center text-white text-2xl font-bold">
                {currentUser?.fullName?.charAt(0) || currentUser?.login?.charAt(0) || 'U'}
              </div>
              <div>
                <div className="font-semibold text-foreground">{currentUser?.fullName || currentUser?.login}</div>
                <div className="text-sm text-muted-foreground">{currentUser?.role?.name}</div>
              </div>
            </div>

            {/* Profile form */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label="To'liq ism"
                value={profileForm.full_name}
                onChange={v => setProfileForm({...profileForm, full_name: v})}
                placeholder="Ism Familiya"
              />
              <FormField
                label="Email"
                type="email"
                value={profileForm.email}
                onChange={v => setProfileForm({...profileForm, email: v})}
                placeholder="email@example.com"
              />
              <FormField
                label="Telefon"
                value={profileForm.phone}
                onChange={v => setProfileForm({...profileForm, phone: v})}
                placeholder="+998901234567"
              />
              <FormField
                label="Login"
                value={profileForm.login}
                onChange={() => {}}
                disabled
              />
              <FormField
                label="Rol"
                value={profileForm.role}
                onChange={() => {}}
                disabled
              />
            </div>

            {/* Password change section */}
            <div className="border-t border-border pt-6">
              <div className="font-medium text-sm mb-3">Parolni o'zgartirish</div>
              <div className="space-y-3">
                {/* Joriy parol */}
                <div className="relative">
                  <input
                    type={showPasswords.old ? 'text' : 'password'}
                    placeholder="Joriy parol"
                    value={passwordForm.oldPassword}
                    onChange={e => setPasswordForm({...passwordForm, oldPassword: e.target.value})}
                    className="w-full px-3 py-2 pr-10 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords({...showPasswords, old: !showPasswords.old})}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {showPasswords.old ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {/* Yangi parol */}
                <div className="relative">
                  <input
                    type={showPasswords.new ? 'text' : 'password'}
                    placeholder="Yangi parol"
                    value={passwordForm.newPassword}
                    onChange={e => setPasswordForm({...passwordForm, newPassword: e.target.value})}
                    className="w-full px-3 py-2 pr-10 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords({...showPasswords, new: !showPasswords.new})}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {showPasswords.new ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {/* Tasdiqlash */}
                <div className="relative">
                  <input
                    type={showPasswords.confirm ? 'text' : 'password'}
                    placeholder="Yangi parolni tasdiqlang"
                    value={passwordForm.confirmPassword}
                    onChange={e => setPasswordForm({...passwordForm, confirmPassword: e.target.value})}
                    className="w-full px-3 py-2 pr-10 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords({...showPasswords, confirm: !showPasswords.confirm})}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {showPasswords.confirm ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );

      case 'clinic':
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Klinika nomi *" value={clinicForm.name} onChange={v => setClinicForm({...clinicForm, name: v})} placeholder="MedClinic" />
              <FormField label="INN" value={clinicForm.tin} onChange={v => setClinicForm({...clinicForm, tin: v})} placeholder="123456789" />
              <div className="sm:col-span-2">
                <FormField label="Manzil" value={clinicForm.address} onChange={v => setClinicForm({...clinicForm, address: v})} placeholder="Toshkent, Yunusobod tumani" />
              </div>
              <FormField label="Telefon" value={clinicForm.phone} onChange={v => setClinicForm({...clinicForm, phone: v})} placeholder="+998712345678" />
              <FormField label="Email" type="email" value={clinicForm.email} onChange={v => setClinicForm({...clinicForm, email: v})} placeholder="info@medclinic.uz" />
              <FormField label="Veb-sayt" value={clinicForm.website} onChange={v => setClinicForm({...clinicForm, website: v})} placeholder="www.medclinic.uz" />
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-sm font-medium mb-1 block">Ish boshlanishi</label>
                  <input type="time" value={clinicForm.work_start} onChange={e => setClinicForm({...clinicForm, work_start: e.target.value})}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div className="flex-1">
                  <label className="text-sm font-medium mb-1 block">Ish tugashi</label>
                  <input type="time" value={clinicForm.work_end} onChange={e => setClinicForm({...clinicForm, work_end: e.target.value})}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
              </div>
            </div>
          </div>
        );

      case 'notifications':
        return (
          <div className="flex flex-col items-center justify-center py-12 text-center gap-3">
            <Bell size={40} className="text-muted-foreground opacity-40" />
            <div className="font-medium text-foreground">Tez kunda</div>
            <div className="text-sm text-muted-foreground max-w-xs">
              SMS, Telegram va Email bildirishnomalar tizimi ishlab chiqilmoqda
            </div>
          </div>
        );
    }
  };

  return (
    <div className="max-w-3xl">
      <div className="flex flex-col sm:flex-row gap-6">
        {/* Tabs */}
        <div className="sm:w-48 flex-shrink-0">
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-border p-2 space-y-0.5">
            {visibleTabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2.5 w-full px-3 py-2.5 rounded-xl text-sm transition-all ${
                  activeTab === tab.id
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1">
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-border p-6">
            <div className="mb-6">
              <h3 className="font-semibold text-foreground">{tabs.find(t => t.id === activeTab)?.label}</h3>
            </div>
            {renderContent()}
            <div className="mt-6 pt-4 border-t border-border flex items-center gap-3">
              <button
                onClick={handleSave}
                disabled={isSaving || clinicLoading}
                className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl text-sm hover:bg-blue-700 transition-colors font-medium disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {(isSaving || clinicLoading) ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Saqlanmoqda...</span>
                  </>
                ) : (
                  <>
                    <Save size={16} />
                    <span>Saqlash</span>
                  </>
                )}
              </button>
              <button className="px-5 py-2.5 border border-border rounded-xl text-sm hover:bg-muted transition-colors">
                Bekor qilish
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
