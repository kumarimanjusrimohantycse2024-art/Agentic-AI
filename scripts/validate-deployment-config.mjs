const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID?.trim();
if (!databaseId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(databaseId)) {
  console.error('Set CLOUDFLARE_D1_DATABASE_ID to the UUID of the tracehire-production D1 database before building for deployment.');
  process.exit(1);
}

const appOrigin = process.env.APP_ORIGIN?.trim();
const productionAppOrigin = 'https://tracehire-agentic-ai.kumarimanjusrimohantycse2024.workers.dev';
const expectedSupabaseUrl = 'https://sotgbohwocaxajbdguov.supabase.co';
const supabaseUrl = process.env.SUPABASE_URL?.trim();
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
const storageSecretKey = process.env.SUPABASE_STORAGE_SECRET_KEY?.trim();
const isOrigin = (value, protocol) => {
  try {
    const url = new URL(value);
    return url.protocol === protocol && url.origin === value && !url.username && !url.password;
  } catch {
    return false;
  }
};

if (process.env.AUTH_MODE !== 'supabase'
  || appOrigin !== productionAppOrigin
  || !isOrigin(appOrigin, 'https:')
  || supabaseUrl !== expectedSupabaseUrl
  || !isOrigin(supabaseUrl, 'https:')
  || !publishableKey
  || !storageSecretKey) {
  console.error('Set AUTH_MODE=supabase, APP_ORIGIN=https://tracehire-agentic-ai.kumarimanjusrimohantycse2024.workers.dev, SUPABASE_URL=https://sotgbohwocaxajbdguov.supabase.co, SUPABASE_PUBLISHABLE_KEY, and the SUPABASE_STORAGE_SECRET_KEY GitHub secret before deploying.');
  process.exit(1);
}
