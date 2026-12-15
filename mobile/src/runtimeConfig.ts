type WebConfig = { supabaseUrl: string; supabaseKey: string; localDemo?: boolean; demoInviteRequired?: boolean };

const webConfig = (globalThis as typeof globalThis & { PASS_WEB_CONFIG?: WebConfig }).PASS_WEB_CONFIG;

export const supabaseUrl = webConfig?.supabaseUrl ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
export const supabaseKey = webConfig?.supabaseKey ?? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const chatApiUrl = webConfig ? globalThis.location.origin : process.env.EXPO_PUBLIC_CHAT_API_URL;
export const localDemo = webConfig?.localDemo === true;
export const demoInviteRequired = webConfig?.demoInviteRequired === true;
