// Starts the app with the real Supabase connection.
import { config } from "./config.js";
import { createSupabaseData } from "./data.js";
import { start } from "./app.js";

const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey && window.supabase);
const data = configured
  ? createSupabaseData(
      window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
        // "implicit" so an email link works even when opened in a different browser than the one that asked for it
        auth: { flowType: "implicit", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    )
  : null;

start({ data, config });

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
