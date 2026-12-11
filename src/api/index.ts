import { DEMO_MODE } from '../config'
import type { Backend } from './backend'
import { LocalBackend } from './local'
import { SupabaseBackend } from './supabase'

export const api: Backend = DEMO_MODE ? new LocalBackend() : new SupabaseBackend()
