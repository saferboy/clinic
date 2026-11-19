import { ShieldX } from 'lucide-react';
import { useNavigate } from 'react-router';

export function ForbiddenPage() {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col items-center justify-center text-center py-24 px-4">
      <div className="w-16 h-16 rounded-2xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center mb-4">
        <ShieldX size={32} className="text-red-600" />
      </div>
      <div className="text-5xl font-bold text-foreground mb-2">403</div>
      <h2 className="text-xl font-semibold text-foreground mb-2">Ruxsat yo'q</h2>
      <p className="text-sm text-muted-foreground max-w-md mb-6">
        Sizning rolingiz bu sahifani ko'rish uchun ruxsatga ega emas. Agar bu xato deb hisoblasangiz, administratorga murojaat qiling.
      </p>
      <button
        onClick={() => navigate('/dashboard', { replace: true })}
        className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm hover:bg-blue-700 transition-colors font-medium"
      >
        Bosh sahifaga qaytish
      </button>
    </div>
  );
}
