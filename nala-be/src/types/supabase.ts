export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string | null
          id: string
          ip_address: string | null
          metadata: Json | null
          resource: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string | null
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          resource: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string | null
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          resource?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_alerts: {
        Row: {
          acknowledged: boolean | null
          category: string
          created_at: string | null
          id: string
          message: string
          session_id: string
          severity: string
        }
        Insert: {
          acknowledged?: boolean | null
          category: string
          created_at?: string | null
          id?: string
          message: string
          session_id: string
          severity: string
        }
        Update: {
          acknowledged?: boolean | null
          category?: string
          created_at?: string | null
          id?: string
          message?: string
          session_id?: string
          severity?: string
        }
        Relationships: [
          {
            foreignKeyName: "clinical_alerts_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_note_templates: {
        Row: {
          assessment: string | null
          created_at: string | null
          id: string
          is_default: boolean | null
          name: string
          objective: string | null
          organisation_id: string
          plan: string | null
          provider_id: string | null
          subjective: string | null
          updated_at: string | null
        }
        Insert: {
          assessment?: string | null
          created_at?: string | null
          id?: string
          is_default?: boolean | null
          name: string
          objective?: string | null
          organisation_id: string
          plan?: string | null
          provider_id?: string | null
          subjective?: string | null
          updated_at?: string | null
        }
        Update: {
          assessment?: string | null
          created_at?: string | null
          id?: string
          is_default?: boolean | null
          name?: string
          objective?: string | null
          organisation_id?: string
          plan?: string | null
          provider_id?: string | null
          subjective?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clinical_note_templates_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clinical_note_templates_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_notes: {
        Row: {
          ai_draft_json: Json | null
          assessment: string | null
          created_at: string | null
          edited_at: string | null
          id: string
          locked: boolean | null
          objective: string | null
          plan: string | null
          provider_edited: boolean | null
          session_id: string
          subjective: string | null
        }
        Insert: {
          ai_draft_json?: Json | null
          assessment?: string | null
          created_at?: string | null
          edited_at?: string | null
          id?: string
          locked?: boolean | null
          objective?: string | null
          plan?: string | null
          provider_edited?: boolean | null
          session_id: string
          subjective?: string | null
        }
        Update: {
          ai_draft_json?: Json | null
          assessment?: string | null
          created_at?: string | null
          edited_at?: string | null
          id?: string
          locked?: boolean | null
          objective?: string | null
          plan?: string | null
          provider_edited?: boolean | null
          session_id?: string
          subjective?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clinical_notes_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      code_suggestions: {
        Row: {
          code: string
          created_at: string | null
          description: string
          id: string
          probability: number | null
          session_id: string
          source: string | null
          status: string | null
        }
        Insert: {
          code: string
          created_at?: string | null
          description: string
          id?: string
          probability?: number | null
          session_id: string
          source?: string | null
          status?: string | null
        }
        Update: {
          code?: string
          created_at?: string | null
          description?: string
          id?: string
          probability?: number | null
          session_id?: string
          source?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "code_suggestions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      icd10_codes: {
        Row: {
          code: string
          description: string
          embedding: string | null
          id: string
          is_billable: boolean | null
          version: string | null
        }
        Insert: {
          code: string
          description: string
          embedding?: string | null
          id?: string
          is_billable?: boolean | null
          version?: string | null
        }
        Update: {
          code?: string
          description?: string
          embedding?: string | null
          id?: string
          is_billable?: boolean | null
          version?: string | null
        }
        Relationships: []
      }
      organisations: {
        Row: {
          address: string | null
          bpjs_code: string | null
          clinic_type: string | null
          created_at: string | null
          id: string
          name: string
          phone: string | null
          plan: string | null
          settings: Json | null
          slug: string
        }
        Insert: {
          address?: string | null
          bpjs_code?: string | null
          clinic_type?: string | null
          created_at?: string | null
          id?: string
          name: string
          phone?: string | null
          plan?: string | null
          settings?: Json | null
          slug: string
        }
        Update: {
          address?: string | null
          bpjs_code?: string | null
          clinic_type?: string | null
          created_at?: string | null
          id?: string
          name?: string
          phone?: string | null
          plan?: string | null
          settings?: Json | null
          slug?: string
        }
        Relationships: []
      }
      providers: {
        Row: {
          created_at: string | null
          display_name: string
          id: string
          language: string | null
          onboarded_at: string | null
          organisation_id: string | null
          role: string | null
          specialty: string | null
          str_number: string | null
        }
        Insert: {
          created_at?: string | null
          display_name: string
          id: string
          language?: string | null
          onboarded_at?: string | null
          organisation_id?: string | null
          role?: string | null
          specialty?: string | null
          str_number?: string | null
        }
        Update: {
          created_at?: string | null
          display_name?: string
          id?: string
          language?: string | null
          onboarded_at?: string | null
          organisation_id?: string | null
          role?: string | null
          specialty?: string | null
          str_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "providers_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      session_references: {
        Row: {
          abstract: string | null
          created_at: string | null
          id: string
          pmid: string
          published_date: string | null
          session_id: string
          title: string | null
          url: string
        }
        Insert: {
          abstract?: string | null
          created_at?: string | null
          id?: string
          pmid: string
          published_date?: string | null
          session_id: string
          title?: string | null
          url: string
        }
        Update: {
          abstract?: string | null
          created_at?: string | null
          id?: string
          pmid?: string
          published_date?: string | null
          session_id?: string
          title?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_references_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          audio_path: string | null
          clarifying_questions: Json | null
          completed_at: string | null
          created_at: string | null
          duration_seconds: number | null
          id: string
          note_format: string | null
          organisation_id: string
          patient_ref: string | null
          pipeline_run_id: string | null
          provider_id: string
          status: string | null
          template_id: string | null
          transcript: string | null
        }
        Insert: {
          audio_path?: string | null
          clarifying_questions?: Json | null
          completed_at?: string | null
          created_at?: string | null
          duration_seconds?: number | null
          id?: string
          note_format?: string | null
          organisation_id: string
          patient_ref?: string | null
          pipeline_run_id?: string | null
          provider_id: string
          status?: string | null
          template_id?: string | null
          transcript?: string | null
        }
        Update: {
          audio_path?: string | null
          clarifying_questions?: Json | null
          completed_at?: string | null
          created_at?: string | null
          duration_seconds?: number | null
          id?: string
          note_format?: string | null
          organisation_id?: string
          patient_ref?: string | null
          pipeline_run_id?: string | null
          provider_id?: string
          status?: string | null
          template_id?: string | null
          transcript?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sessions_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "clinical_note_templates"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
