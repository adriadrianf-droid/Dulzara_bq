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
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div
        className="fixed inset-0"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md max-h-[90dvh] bg-white rounded-3xl shadow-2xl overflow-hidden border border-[#E8BFCB] z-10 flex flex-col">
        {/* Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-b from-[#F7E5E9] to-[#FFFDF9] border-b border-[#E8BFCB]/50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white shadow-xs flex items-center justify-center border border-[#E8BFCB] shrink-0">
              <Lock className="w-5 h-5 text-[#B9788B]" />
            </div>
            <div>
              <h3 className="text-base font-serif-brand font-semibold text-[#382A30]">
                Acceso Administrativo
              </h3>
              <p className="text-xs text-[#382A30]/60">Dulzara · Panel Privado</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={handleClose}
            aria-label="Cerrar modal"
            className="p-1.5 text-[#382A30]/60 hover:text-[#382A30] rounded-full hover:bg-white disabled:opacity-40 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs space-y-2">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
                <span>{error}</span>
              </div>
              {isProviderDisabled && (
                <a
                  href="https://console.firebase.google.com/project/turing-valor-007pf/authentication/providers"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-red-900 underline hover:text-red-700 pl-6"
                >
                  Abrir Firebase Console para activar Correo y contraseña →
                </a>
              )}
            </div>
          )}

          {infoMessage && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {pendingVerificationEmail ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#FFFDF9] border border-[#E8BFCB] space-y-2">
                <p className="text-sm font-semibold text-[#382A30]">
                  Confirma tu correo una sola vez
                </p>
                <p className="text-xs text-[#382A30]/75 leading-relaxed">
                  Tu acceso con <span className="font-semibold text-[#382A30]">{pendingVerificationEmail}</span> es correcto, pero Firebase exige verificar el correo la primera vez para habilitar permisos de escritura en la base de datos.
                </p>
              </div>

              <button
                type="button"
                onClick={handleConfirmVerification}
                disabled={isLoading}
                className="w-full py-3 px-4 bg-[#B9788B] hover:bg-[#a6687a] text-white font-medium text-xs sm:text-sm rounded-full transition-all shadow-sm flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 cursor-pointer"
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
                className="w-full py-2.5 px-4 bg-white border border-[#E8BFCB] hover:border-[#B9788B] text-[#382A30] font-medium text-xs rounded-full transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#B9788B]" />
                <span>Reenviar enlace de verificación</span>
              </button>

              <button
                type="button"
                onClick={handleBackToForm}
                disabled={isLoading}
                className="w-full py-2 text-xs text-[#382A30]/60 hover:text-[#382A30] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver al formulario</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#382A30] mb-1">
                  Correo Electrónico
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#382A30]/40 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ej: correo@ejemplo.com"
                    className="w-full pl-9 pr-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-[#E8BFCB] focus:border-[#B9788B] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#382A30] mb-1">
                  Contraseña
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#382A30]/40 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-[#E8BFCB] focus:border-[#B9788B] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 px-4 bg-[#B9788B] hover:bg-[#a6687a] text-white font-medium text-xs sm:text-sm rounded-full transition-all shadow-sm flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 cursor-pointer"
              >
                <span>{isLoading ? 'Verificando acceso...' : 'Ingresar al Panel'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          <p className="text-[11px] text-[#382A30]/60 text-center">
            Protegido con Firebase Authentication y Cloud Firestore Rules.
          </p>
        </div>
      </div>
    </div>
  );
};
