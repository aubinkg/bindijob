// supabase.js
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

// URL et clé sont stockées dans ton fichier .env
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  throw new Error(
    '⚠️  Configure SUPABASE_URL et SUPABASE_KEY dans le fichier .env'
  );
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
