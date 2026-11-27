import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

export interface AdminUser {
  uid: string;
  email: string;
  name: string;
  role: 'superadmin' | 'admin';
  lastLogin: string;
}

export type EmailLoginResult =
  | { status: 'authenticated'; user: AdminUser }
  | { status: 'needs_verification'; email: string; verificationEmailSent: boolean };

export const AUTHORIZED_ADMIN_EMAILS = [
  'dulzara.bq@gmail.com',
  'rosalessanjuancristian@gmail.com',
];

function isSuperAdminEmail(email: string): boolean {
  const lower = email.toLowerCase();
  return AUTHORIZED_ADMIN_EMAILS.some((adm) => adm.toLowerCase() === lower);
}

function buildAdminUser(
  uid: string,
  email: string,
  displayName?: string | null,
  isSuper = true
): AdminUser {
  return {
    uid,
    email,
    name:
      email.toLowerCase() === 'dulzara.bq@gmail.com'
        ? 'Dulzara Admin'
        : displayName || email.split('@')[0],
    role: isSuper ? 'superadmin' : 'admin',
    lastLogin: new Date().toISOString(),
  };
}

class AuthService {
  private currentUser: AdminUser | null = null;
  private listeners: ((user: AdminUser | null) => void)[] = [];

  constructor() {
    onAuthStateChanged(auth, async (user: User | null) => {
      if (user && user.email) {
        const isAdmin = await this.checkIsAdmin(user);
        if (isAdmin) {
          this.currentUser = buildAdminUser(
            user.uid,
            user.email,
            user.displayName,
            isSuperAdminEmail(user.email)
          );
        } else {
          this.currentUser = null;
        }
      } else {
        this.currentUser = null;
      }
      this.notifyListeners();
    });
  }

  private notifyListeners() {
    for (const listener of this.listeners) {
      listener(this.currentUser);
    }
  }

  onAuthChanged(callback: (user: AdminUser | null) => void): () => void {
    this.listeners.push(callback);
    callback(this.currentUser);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  getCurrentUser(): AdminUser | null {
    if (!auth.currentUser) {
      return null;
    }
    return this.currentUser;
  }

  hasActiveFirebaseSession(): boolean {
    return Boolean(auth.currentUser && this.currentUser);
  }

  async checkIsAdmin(user: User): Promise<boolean> {
    if (!user.email) return false;
    if (isSuperAdminEmail(user.email) && user.emailVerified) {
      return true;
    }
    try {
      const adminDoc = await getDoc(doc(db, 'admins', user.uid));
      return adminDoc.exists();
    } catch {
      return false;
    }
  }

  private async ensureAdminDocument(user: User, isSuper: boolean): Promise<void> {
    if (!isSuper || !user.email || !user.emailVerified) return;
    const now = new Date().toISOString();
    try {
      await setDoc(
        doc(db, 'admins', user.uid),
        {
          email: user.email,
          role: 'superadmin',
          createdAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
    } catch {
      // Safe to ignore if offline; verified admin email is also authorized directly in Firestore Rules
    }
  }

  /**
   * Email and Password Sign In strictly backed by Firebase Authentication.
   * Supports one-time Firebase email verification so email/password admin accounts
   * receive full verified Firestore write permissions without bypassing security rules.
   */
  async loginWithEmail(email: string, pass: string): Promise<EmailLoginResult> {
    const cleanEmail = email.trim();
    if (!cleanEmail || !pass) {
      throw new Error('Ingresa tu correo electrónico y contraseña.');
    }

    try {
      let userCredential;
      try {
        userCredential = await signInWithEmailAndPassword(auth, cleanEmail, pass);
      } catch (signInErr: unknown) {
        const signInCode = (signInErr as { code?: string })?.code;
        const canAutoRegister =
          isSuperAdminEmail(cleanEmail) &&
          (signInCode === 'auth/user-not-found' ||
            signInCode === 'auth/invalid-credential' ||
            signInCode === 'auth/invalid-login-credentials');

        if (canAutoRegister) {
          try {
            userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
          } catch (createErr: unknown) {
            const createCode = (createErr as { code?: string })?.code;
            if (createCode === 'auth/email-already-in-use') {
              throw new Error('Contraseña incorrecta para este correo.');
            }
            if (createCode === 'auth/weak-password') {
              throw new Error('La contraseña debe tener al menos 6 caracteres en Firebase.');
            }
            throw createErr;
          }
        } else {
          throw signInErr;
        }
      }

      const user = userCredential.user;

      if (!user.email) {
        await signOut(auth);
        throw new Error('La cuenta no contiene un correo válido.');
      }

      const isAdmin = await this.checkIsAdmin(user);
      if (isAdmin) {
        const isSuper = isSuperAdminEmail(user.email);
        await this.ensureAdminDocument(user, isSuper);
        const adminUser = buildAdminUser(user.uid, user.email, user.displayName, isSuper);
        this.currentUser = adminUser;
        this.notifyListeners();
        return { status: 'authenticated', user: adminUser };
      }

      if (isSuperAdminEmail(user.email) && !user.emailVerified) {
        let verificationEmailSent = false;
        try {
          await sendEmailVerification(user);
          verificationEmailSent = true;
        } catch {
          // If Firebase rate-limits repeated emails, still show the verification step cleanly
          verificationEmailSent = false;
        }
        return {
          status: 'needs_verification',
          email: user.email,
          verificationEmailSent,
        };
      }

      await signOut(auth);
      throw new Error('Este correo no tiene permisos de administrador en Dulzara.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      const message = (err as { message?: string })?.message;

      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/admin-restricted-operation'
      ) {
        const providerErr = new Error(
          'Firebase todavía tiene desactivado el acceso con Correo electrónico y contraseña en tu proyecto. Actívalo una sola vez en Firebase Console → Authentication → Sign-in method.'
        );
        (providerErr as { code?: string }).code = 'auth/operation-not-allowed';
        throw providerErr;
      }
      if (
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials'
      ) {
        throw new Error(
          'Correo o contraseña incorrectos. Verifica tus datos registrados en Firebase Authentication.'
        );
      }
      if (code === 'auth/invalid-email') {
        throw new Error('Formato de correo electrónico no válido.');
      }
      if (code === 'auth/too-many-requests') {
        throw new Error(
          'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.'
        );
      }
      throw new Error(message || 'Error de autenticación.');
    }
  }

  /**
   * Re-sends the Firebase email verification link to the currently signed-in admin account.
   */
  async resendVerificationEmail(): Promise<void> {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Vuelve a ingresar tu correo y contraseña para enviar el enlace.');
    }
    try {
      await sendEmailVerification(user);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/too-many-requests') {
        throw new Error(
          'Ya enviamos un enlace recientemente. Revisa tu bandeja de entrada y correo no deseado (spam) antes de intentar de nuevo.'
        );
      }
      throw new Error('No se pudo reenviar el correo de verificación. Intenta nuevamente en unos segundos.');
    }
  }

  /**
   * Reloads the Firebase user profile and refreshes the ID token after the admin clicks
   * the verification link, immediately unlocking Firestore admin permissions.
   */
  async confirmEmailVerification(): Promise<AdminUser> {
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('La sesión expiró. Ingresa nuevamente tu correo y contraseña.');
    }

    await user.reload();
    await user.getIdToken(true);

    const isAdmin = await this.checkIsAdmin(user);
    if (!isAdmin) {
      throw new Error(
        'Todavía no detectamos el correo verificado. Abre el enlace que llegó a tu correo (revisa también Spam) y presiona este botón nuevamente.'
      );
    }

    const isSuper = isSuperAdminEmail(user.email);
    await this.ensureAdminDocument(user, isSuper);
    const adminUser = buildAdminUser(user.uid, user.email, user.displayName, isSuper);
    this.currentUser = adminUser;
    this.notifyListeners();
    return adminUser;
  }

  async logout(): Promise<void> {
    try {
      await signOut(auth);
    } catch {
      // Ignored
    }
    this.currentUser = null;
    this.notifyListeners();
  }
}

export const authService = new AuthService();
