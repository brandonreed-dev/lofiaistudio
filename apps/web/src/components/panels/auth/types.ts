/** Which form the sign-in page is showing. */
export type AuthMode = 'login' | 'register';

/** The values a sign-in or registration form holds. */
export interface AuthCredentials {
  name: string;
  email: string;
  password: string;
}
