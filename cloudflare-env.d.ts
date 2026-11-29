declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    AUTH_MODE?: string;
    APP_ORIGIN?: string;
    SUPABASE_URL?: string;
    SUPABASE_PUBLISHABLE_KEY?: string;
    SUPABASE_STORAGE_SECRET_KEY?: string;
  }
}
