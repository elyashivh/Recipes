// Connection settings. Both values are safe to publish: the database only lets in signed-in family members.
export const config = {
  supabaseUrl: "https://lxuveivgbunmwbuvesbm.supabase.co",
  supabaseAnonKey:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx4dXZlaXZnYnVubXdidXZlc2JtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4ODkyNzAsImV4cCI6MjExMTQ2NTI3MH0.ECP6GsBBimqFZet66QI1ARHzbBHm0s5jE4_daHbCkzo",
  // true once Google sign-in is turned on in Supabase (Authentication → Providers → Google)
  googleSignIn: false,
  // true only if the sign-in email includes a code ({{ .Token }}). On Supabase's free built-in email the
  // templates can't be edited, so the email has a link only.
  emailCodes: false,
};
