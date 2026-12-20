import React, { useState, useEffect } from 'react';
import {
  X,
  Lock,
  Mail,
  ShieldAlert,
  KeyRound,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import { authService, AdminUser } from '../services/authService';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: AdminUser) => void;
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isProviderDisabled, setIsProviderDisabled] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);

  const handleClose = () => {
    if (isLoading) return;
    if (pendingVerificationEmail) {
      void authService.logout();
      setPendingVerificationEmail(null);
    }
    setError(null);
    setIsProviderDisabled(false);
    setInfoMessage(null);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        if (pendingVerificationEmail) {
          void authService.logout();
          setPendingVerificationEmail(null);
        }
        setError(null);
        setInfoMessage(null);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onClose, pendingVerificationEmail]);

  if (!isOpen) return null;

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsProviderDisabled(false);
    setInfoMessage(null);
    setIsLoading(true);

    try {
      const result = await authService.loginWithEmail(email, password);
      if (result.status === 'authenticated') {
        setPendingVerificationEmail(null);
        onLoginSuccess(result.user);
        onClose();
      } else {
        setPendingVerificationEmail(result.email);
        setInfoMessage(
          result.verificationEmailSent
            ? `Enviamos un enlace de verificación a ${result.email}. Revisa tu bandeja de entrada o carpeta de spam.`
            : `Revisa tu bandeja de entrada o spam en ${result.email}, o presiona «Reenviar enlace».`
        );
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      const msg = err instanceof Error ? err.message : 'Error al iniciar sesión.';
      setIsProviderDisabled(code === 'auth/operation-not-allowed');
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmVerification = async () => {
    setError(null);
    setInfoMessage(null);
    setIsLoading(true);
    try {
      const user = await authService.confirmEmailVerification();
      setPendingVerificationEmail(null);
      onLoginSuccess(user);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo comprobar la verificación.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setInfoMessage(null);
    setIsLoading(true);
    try {
      await authService.resendVerificationEmail();
      setInfoMessage(
        `Enlace reenviado a ${pendingVerificationEmail}. Ábrelo y luego pulsa «Ya verifiqué mi correo».`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo reenviar el enlace.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleBackToForm = async () => {
    if (isLoading) return;
    await authService.logout();
    setPendingVerificationEmail(null);
    setError(null);
    setInfoMessage(null);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div
        className="fixed inset-0"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md max-h-[90dvh] bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/60 z-10 flex flex-col">
        {/* Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-b from-[#F7ECEF] to-[#FFFDFB] border-b border-[#DEC0CA]/45 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#FFFDFB] shadow-xs flex items-center justify-center border border-[#DEC0CA]/60 shrink-0">
              <Lock className="w-5 h-5 text-[#A84B68]" />
            </div>
            <div>
              <h3 className="text-base font-serif-brand font-semibold text-[#592B40]">
                Acceso Administrativo
              </h3>
              <p className="text-xs text-[#7A4E63]">Dulzara · Panel Privado</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={handleClose}
            aria-label="Cerrar modal"
            className="p-1.5 text-[#7A4E63] hover:text-[#592B40] rounded-full hover:bg-[#FFFDFB] disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4">
          {error && (
            <div className="p-3.5 rounded-xl bg-[#FDF0F3] border border-[#A6203F]/30 text-[#A6203F] text-xs space-y-2">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 text-[#A6203F] mt-0.5" />
                <span>{error}</span>
              </div>
              {isProviderDisabled && (
                <a
                  href="https://console.firebase.google.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-[#A6203F] underline hover:text-[#592B40] pl-6"
                >
                  Abrir Firebase Console para activar Correo y contraseña →
                </a>
              )}
            </div>
          )}

          {infoMessage && (
            <div className="p-3.5 rounded-xl bg-[#E8F3EC] border border-[#215B44]/30 text-[#215B44] text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#215B44] mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {pendingVerificationEmail ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/55 space-y-2">
                <p className="text-sm font-semibold text-[#592B40]">
                  Confirma tu correo una sola vez
                </p>
                <p className="text-xs text-[#7A4E63] leading-relaxed">
                  Tu acceso con <span className="font-semibold text-[#592B40]">{pendingVerificationEmail}</span> es correcto, pero Firebase exige verificar el correo la primera vez para habilitar permisos de escritura en la base de datos.
                </p>
              </div>

              <button
                type="button"
                onClick={handleConfirmVerification}
                disabled={isLoading}
                className="btn-dulzara-primary w-full py-3 px-4 font-semibold text-xs sm:text-sm rounded-full transition-all flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isLoading ? 'Comprobando verificación...' : 'Ya verifiqué mi correo · Ingresar'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleResendVerification}
                disabled={isLoading}
                className="btn-dulzara-secondary w-full py-2.5 px-4 font-medium text-xs rounded-full transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#A84B68]" />
                <span>Reenviar enlace de verificación</span>
              </button>

              <button
                type="button"
                onClick={handleBackToForm}
                disabled={isLoading}
                className="w-full py-2 text-xs text-[#7A4E63] hover:text-[#592B40] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver al formulario</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#592B40] mb-1">
                  Correo Electrónico
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#7A4E63]/70 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ej: correo@ejemplo.com"
                    className="w-full pl-9 pr-3.5 py-2.5 text-xs sm:text-sm rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] text-[#592B40] placeholder-[#7A4E63]/65 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#592B40] mb-1">
                  Contraseña
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#7A4E63]/70 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3.5 py-2.5 text-xs sm:text-sm rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] text-[#592B40] placeholder-[#7A4E63]/65 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="btn-dulzara-primary w-full py-3 px-4 font-semibold text-xs sm:text-sm rounded-full transition-all flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 cursor-pointer"
              >
                <span>{isLoading ? 'Verificando acceso...' : 'Ingresar al Panel'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          <p className="text-[11px] text-[#7A4E63] text-center">
            Protegido con Firebase Authentication y Cloud Firestore Rules.
          </p>
        </div>
      </div>
    </div>
  );
};
