// Connection settings. Fill these in after creating the Supabase project (see README).
// Both values are safe to publish: the database only lets in signed-in family members.
export const config = {
  supabaseUrl: "",       // e.g. "https://abcdefghijkl.supabase.co"
  supabaseAnonKey: "",   // Project Settings → API → "anon" / "publishable" key
  googleSignIn: false,   // true once Google sign-in is turned on in Supabase (Authentication → Providers)
};
