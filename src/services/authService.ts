import type { User } from 'firebase/auth';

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

const ADMIN_SESSION_HINT_KEY = 'dulzara_admin_session_hint';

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

function readAdminSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ADMIN_SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeAdminSessionHint(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.localStorage.setItem(ADMIN_SESSION_HINT_KEY, '1');
    } else {
      window.localStorage.removeItem(ADMIN_SESSION_HINT_KEY);
    }
  } catch {
    // Blocked storage — admin session still works in memory
  }
}

interface FirebaseAuthDeps {
  auth: import('firebase/auth').Auth;
  db: import('firebase/firestore').Firestore;
  authMod: typeof import('firebase/auth');
  firestoreMod: typeof import('firebase/firestore');
}

class AuthService {
  private currentUser: AdminUser | null = null;
  private rawFirebaseUser: User | null = null;
  private testAdminOverride: AdminUser | null = null;
  private listeners: ((user: AdminUser | null) => void)[] = [];
  private depsPromise: Promise<FirebaseAuthDeps> | null = null;
  private listenerAttached = false;

  constructor() {
    // Public shoppers NEVER download the Firebase Auth/Firestore SDK (~648 kB).
    // Only returning admins (marked via a non-sensitive boolean hint) auto-hydrate Firebase Auth on page load.
    if (readAdminSessionHint()) {
      void this.ensureAuthListener();
    }
  }

  /** Test-only hook for automated real-function verification (never invoked in production). */
  __setTestAdminUserForTesting(user: AdminUser | null): void {
    this.testAdminOverride = user;
    this.currentUser = user;
    this.rawFirebaseUser = user
      ? ({
          uid: user.uid,
          email: user.email,
          displayName: user.name,
          emailVerified: true,
          getIdToken: async () => 'test-admin-id-token',
        } as unknown as User)
      : null;
    this.notifyListeners();
  }

  private async loadFirebaseDeps(): Promise<FirebaseAuthDeps> {
    if (!this.depsPromise) {
      this.depsPromise = Promise.all([
        import('../lib/firebase'),
        import('firebase/auth'),
        import('firebase/firestore'),
      ]).then(([firebaseLib, authMod, firestoreMod]) => ({
        auth: firebaseLib.auth,
        db: firebaseLib.db,
        authMod,
        firestoreMod,
      }));
    }
    return this.depsPromise;
  }

  async ensureAuthListener(): Promise<void> {
    if (this.listenerAttached) return;
    this.listenerAttached = true;

    try {
      const { auth, authMod } = await this.loadFirebaseDeps();
      authMod.onAuthStateChanged(auth, async (user: User | null) => {
        this.rawFirebaseUser = user;
        if (user && user.email) {
          const isAdmin = await this.checkIsAdmin(user);
          if (isAdmin) {
            this.currentUser = buildAdminUser(
              user.uid,
              user.email,
              user.displayName,
              isSuperAdminEmail(user.email)
            );
            writeAdminSessionHint(true);
          } else {
            this.currentUser = null;
          }
        } else {
          this.currentUser = null;
          writeAdminSessionHint(false);
        }
        this.notifyListeners();
      });
    } catch {
      this.listenerAttached = false;
    }
  }

  private notifyListeners() {
    for (const listener of this.listeners) {
      listener(this.getCurrentUser());
    }
  }

  onAuthChanged(callback: (user: AdminUser | null) => void): () => void {
    this.listeners.push(callback);
    callback(this.getCurrentUser());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  getCurrentUser(): AdminUser | null {
    if (this.testAdminOverride) {
      return this.testAdminOverride;
    }
    if (!this.rawFirebaseUser) {
      return null;
    }
    return this.currentUser;
  }

  getRawFirebaseUser(): User | null {
    return this.rawFirebaseUser;
  }

  async getIdToken(forceRefresh = false): Promise<string | null> {
    if (this.testAdminOverride) return 'test-admin-id-token';
    if (!this.rawFirebaseUser) return null;
    try {
      return await this.rawFirebaseUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  }

  async checkIsAdmin(user: User): Promise<boolean> {
    if (!user.email) return false;
    if (isSuperAdminEmail(user.email) && user.emailVerified) {
      return true;
    }
    try {
      const { db, firestoreMod } = await this.loadFirebaseDeps();
      const adminDoc = await firestoreMod.getDoc(firestoreMod.doc(db, 'admins', user.uid));
      return adminDoc.exists();
    } catch {
      return false;
    }
  }

  private async ensureAdminDocument(user: User, isSuper: boolean): Promise<void> {
    if (!isSuper || !user.email || !user.emailVerified) return;
    const now = new Date().toISOString();
    try {
      const { db, firestoreMod } = await this.loadFirebaseDeps();
      await firestoreMod.setDoc(
        firestoreMod.doc(db, 'admins', user.uid),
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
   * Dynamically loads Firebase SDK only when an admin actually signs in.
   */
  async loginWithEmail(email: string, pass: string): Promise<EmailLoginResult> {
    const cleanEmail = email.trim();
    if (!cleanEmail || !pass) {
      throw new Error('Ingresa tu correo electrónico y contraseña.');
    }

    await this.ensureAuthListener();
    const { auth, authMod } = await this.loadFirebaseDeps();

    try {
      let userCredential;
      try {
        userCredential = await authMod.signInWithEmailAndPassword(auth, cleanEmail, pass);
      } catch (signInErr: unknown) {
        const signInCode = (signInErr as { code?: string })?.code;
        const canAutoRegister =
          isSuperAdminEmail(cleanEmail) &&
          (signInCode === 'auth/user-not-found' ||
            signInCode === 'auth/invalid-credential' ||
            signInCode === 'auth/invalid-login-credentials');

        if (canAutoRegister) {
          try {
            userCredential = await authMod.createUserWithEmailAndPassword(auth, cleanEmail, pass);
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
      this.rawFirebaseUser = user;

      if (!user.email) {
        await authMod.signOut(auth);
        this.rawFirebaseUser = null;
        throw new Error('La cuenta no contiene un correo válido.');
      }

      const isAdmin = await this.checkIsAdmin(user);
      if (isAdmin) {
        const isSuper = isSuperAdminEmail(user.email);
        await this.ensureAdminDocument(user, isSuper);
        const adminUser = buildAdminUser(user.uid, user.email, user.displayName, isSuper);
        this.currentUser = adminUser;
        writeAdminSessionHint(true);
        this.notifyListeners();
        return { status: 'authenticated', user: adminUser };
      }

      if (isSuperAdminEmail(user.email) && !user.emailVerified) {
        let verificationEmailSent = false;
        try {
          await authMod.sendEmailVerification(user);
          verificationEmailSent = true;
        } catch {
          verificationEmailSent = false;
        }
        return {
          status: 'needs_verification',
          email: user.email,
          verificationEmailSent,
        };
      }

      await authMod.signOut(auth);
      this.rawFirebaseUser = null;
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
    const { auth, authMod } = await this.loadFirebaseDeps();
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Vuelve a ingresar tu correo y contraseña para enviar el enlace.');
    }
    try {
      await authMod.sendEmailVerification(user);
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
    const { auth } = await this.loadFirebaseDeps();
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error('La sesión expiró. Ingresa nuevamente tu correo y contraseña.');
    }

    await user.reload();
    await user.getIdToken(true);
    this.rawFirebaseUser = user;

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
    writeAdminSessionHint(true);
    this.notifyListeners();
    return adminUser;
  }

  async logout(): Promise<void> {
    try {
      if (this.depsPromise) {
        const { auth, authMod } = await this.loadFirebaseDeps();
        await authMod.signOut(auth);
      }
    } catch {
      // Ignored
    }
    this.rawFirebaseUser = null;
    this.currentUser = null;
    writeAdminSessionHint(false);
    this.notifyListeners();
  }
}

export const authService = new AuthService();
