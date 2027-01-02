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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      ai_analyses: {
        Row: {
          generated_at: string
          result: NonNullable<Json>
          ticker: string
          valuation_as_of: string
        }
        ComputedFields: never
        Insert: {
          generated_at?: string
          result: NonNullable<Json>
          ticker: string
          valuation_as_of: string
        }
        Update: {
          generated_at?: string
          result?: NonNullable<Json>
          ticker?: string
          valuation_as_of?: string
        }
        Relationships: []
      }
      brokerage_holdings: {
        Row: {
          asset_class: string | null
          brokerage_id: string
          cost_basis: number | null
          currency: string | null
          id: string
          market_value: number | null
          name: string | null
          quantity: number
          sector: string | null
          symbol: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_class?: string | null
          brokerage_id: string
          cost_basis?: number | null
          currency?: string | null
          id?: string
          market_value?: number | null
          name?: string | null
          quantity?: number
          sector?: string | null
          symbol: string
          updated_at?: string
          user_id: string
        }
        Update: {
          asset_class?: string | null
          brokerage_id?: string
          cost_basis?: number | null
          currency?: string | null
          id?: string
          market_value?: number | null
          name?: string | null
          quantity?: number
          sector?: string | null
          symbol?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "brokerage_holdings_brokerage_id_fkey"
            columns: ["brokerage_id"]
            isOneToOne: false
            referencedRelation: "linked_brokerages"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          content: string
          created_at: string
          forecasts: Json | null
          id: string
          is_error: boolean
          role: string
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          forecasts?: Json | null
          id?: string
          is_error?: boolean
          role: string
          thread_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          forecasts?: Json | null
          id?: string
          is_error?: boolean
          role?: string
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "chat_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_threads: {
        Row: {
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      classification_state: {
        Row: {
          period_end: string | null
          ticker: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          period_end?: string | null
          ticker: string
          type: string
          updated_at?: string
        }
        Update: {
          period_end?: string | null
          ticker?: string
          type?: string
          updated_at?: string
        }
        Relationships: []
      }
      erp_cache: {
        Row: {
          as_of: string
          id: string
          rate: number
          refreshed_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          as_of: string
          id: string
          rate: number
          refreshed_at?: string
          source: string
        }
        Update: {
          as_of?: string
          id?: string
          rate?: number
          refreshed_at?: string
          source?: string
        }
        Relationships: []
      }
      forecast_archive: {
        Row: {
          actual: number | null
          analyst: number | null
          analyst_weight: number | null
          cik: string
          close_date: string | null
          due: string
          observed: string
          origin: string
          peer: number | null
          published_target: number | null
          revision: string
          settled_at: string | null
          sic: number | null
          spot: number
          status: string
          ticker: string
          tier: string | null
          vintage: string
        }
        ComputedFields: never
        Insert: {
          actual?: number | null
          analyst?: number | null
          analyst_weight?: number | null
          cik: string
          close_date?: string | null
          due: string
          observed: string
          origin: string
          peer?: number | null
          published_target?: number | null
          revision: string
          settled_at?: string | null
          sic?: number | null
          spot: number
          status: string
          ticker: string
          tier?: string | null
          vintage: string
        }
        Update: {
          actual?: number | null
          analyst?: number | null
          analyst_weight?: number | null
          cik?: string
          close_date?: string | null
          due?: string
          observed?: string
          origin?: string
          peer?: number | null
          published_target?: number | null
          revision?: string
          settled_at?: string | null
          sic?: number | null
          spot?: number
          status?: string
          ticker?: string
          tier?: string | null
          vintage?: string
        }
        Relationships: []
      }
      fundamentals: {
        Row: {
          debt_to_equity: number | null
          dividend_yield: number | null
          eps: number | null
          eps_beat_streak: number | null
          eps_miss_streak: number | null
          fcf_growth: number | null
          forward_pe: number | null
          fundamental_score: number | null
          pe_ratio: number | null
          profit_margins: number | null
          revenue_growth: number | null
          sector: string | null
          sector_avg_pe: number | null
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          debt_to_equity?: number | null
          dividend_yield?: number | null
          eps?: number | null
          eps_beat_streak?: number | null
          eps_miss_streak?: number | null
          fcf_growth?: number | null
          forward_pe?: number | null
          fundamental_score?: number | null
          pe_ratio?: number | null
          profit_margins?: number | null
          revenue_growth?: number | null
          sector?: string | null
          sector_avg_pe?: number | null
          symbol: string
          updated_at?: string
        }
        Update: {
          debt_to_equity?: number | null
          dividend_yield?: number | null
          eps?: number | null
          eps_beat_streak?: number | null
          eps_miss_streak?: number | null
          fcf_growth?: number | null
          forward_pe?: number | null
          fundamental_score?: number | null
          pe_ratio?: number | null
          profit_margins?: number | null
          revenue_growth?: number | null
          sector?: string | null
          sector_avg_pe?: number | null
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      investing_philosophy: {
        Row: {
          asset_allocation_rules: string | null
          id: string
          market_insights_style: string | null
          philosophy_text: string
          risk_guidance: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          asset_allocation_rules?: string | null
          id?: string
          market_insights_style?: string | null
          philosophy_text: string
          risk_guidance?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          asset_allocation_rules?: string | null
          id?: string
          market_insights_style?: string | null
          philosophy_text?: string
          risk_guidance?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      investment_assessments: {
        Row: {
          created_at: string
          date_of_birth: string
          id: string
          income_stability: string
          investment_amount: number
          investment_experience: string
          investment_goal: string
          investment_timeline: string
          recurring_amount: number | null
          recurring_frequency: string | null
          recurring_investment: boolean
          risk_tolerance: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_of_birth: string
          id?: string
          income_stability: string
          investment_amount: number
          investment_experience: string
          investment_goal: string
          investment_timeline: string
          recurring_amount?: number | null
          recurring_frequency?: string | null
          recurring_investment?: boolean
          risk_tolerance: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          date_of_birth?: string
          id?: string
          income_stability?: string
          investment_amount?: number
          investment_experience?: string
          investment_goal?: string
          investment_timeline?: string
          recurring_amount?: number | null
          recurring_frequency?: string | null
          recurring_investment?: boolean
          risk_tolerance?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      linked_brokerages: {
        Row: {
          created_at: string
          id: string
          institution_id: string | null
          institution_name: string
          last_sync_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          institution_id?: string | null
          institution_name: string
          last_sync_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          institution_id?: string | null
          institution_name?: string
          last_sync_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      peer_sets: {
        Row: {
          peers: string[]
          rationale: string
          ticker: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          peers: string[]
          rationale: string
          ticker: string
          updated_at?: string
        }
        Update: {
          peers?: string[]
          rationale?: string
          ticker?: string
          updated_at?: string
        }
        Relationships: []
      }
      plaid_items: {
        Row: {
          access_token: string
          brokerage_id: string
          created_at: string
          id: string
          item_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          brokerage_id: string
          created_at?: string
          id?: string
          item_id: string
          user_id: string
        }
        Update: {
          access_token?: string
          brokerage_id?: string
          created_at?: string
          id?: string
          item_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plaid_items_brokerage_id_fkey"
            columns: ["brokerage_id"]
            isOneToOne: false
            referencedRelation: "linked_brokerages"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_recommendations: {
        Row: {
          allocation_alternatives: number
          allocation_bonds: number
          allocation_cash: number
          allocation_etfs: number
          allocation_stocks: number
          assessment_id: string
          created_at: string
          id: string
          rationale: string | null
          recommended_funds: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          allocation_alternatives?: number
          allocation_bonds: number
          allocation_cash: number
          allocation_etfs: number
          allocation_stocks: number
          assessment_id: string
          created_at?: string
          id?: string
          rationale?: string | null
          recommended_funds: NonNullable<Json>
          user_id: string
        }
        Update: {
          allocation_alternatives?: number
          allocation_bonds?: number
          allocation_cash?: number
          allocation_etfs?: number
          allocation_stocks?: number
          assessment_id?: string
          created_at?: string
          id?: string
          rationale?: string | null
          recommended_funds?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_recommendations_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "investment_assessments"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_holdings: {
        Row: {
          avg_cost_basis: number
          created_at: string
          id: string
          name: string
          quantity: number
          symbol: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avg_cost_basis?: number
          created_at?: string
          id?: string
          name: string
          quantity?: number
          symbol: string
          updated_at?: string
          user_id: string
        }
        Update: {
          avg_cost_basis?: number
          created_at?: string
          id?: string
          name?: string
          quantity?: number
          symbol?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      practice_portfolios: {
        Row: {
          cash_balance: number
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cash_balance?: number
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cash_balance?: number
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      practice_trades: {
        Row: {
          created_at: string
          id: string
          name: string
          price_per_share: number
          quantity: number
          symbol: string
          total_amount: number
          trade_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          price_per_share: number
          quantity: number
          symbol: string
          total_amount: number
          trade_type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          price_per_share?: number
          quantity?: number
          symbol?: string
          total_amount?: number
          trade_type?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          date_of_birth: string | null
          email: string | null
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sec_company_facts_cache: {
        Row: {
          cik: string
          fetched_at: string
          raw_response: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          cik: string
          fetched_at?: string
          raw_response: NonNullable<Json>
        }
        Update: {
          cik?: string
          fetched_at?: string
          raw_response?: NonNullable<Json>
        }
        Relationships: []
      }
      sec_company_profile_cache: {
        Row: {
          cik: string
          fetched_at: string
          raw_response: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          cik: string
          fetched_at?: string
          raw_response: NonNullable<Json>
        }
        Update: {
          cik?: string
          fetched_at?: string
          raw_response?: NonNullable<Json>
        }
        Relationships: []
      }
      sec_ticker_cache: {
        Row: {
          fetched_at: string
          id: string
          raw_response: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          fetched_at?: string
          id: string
          raw_response: NonNullable<Json>
        }
        Update: {
          fetched_at?: string
          id?: string
          raw_response?: NonNullable<Json>
        }
        Relationships: []
      }
      securities: {
        Row: {
          created_at: string
          exchange: string | null
          id: string
          ipo_date: string | null
          is_active: boolean
          name: string
          sector: string | null
          source: string
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exchange?: string | null
          id?: string
          ipo_date?: string | null
          is_active?: boolean
          name: string
          sector?: string | null
          source?: string
          symbol: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          exchange?: string | null
          id?: string
          ipo_date?: string | null
          is_active?: boolean
          name?: string
          sector?: string | null
          source?: string
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      securities_universe: {
        Row: {
          asset_type: string
          exchange: string | null
          is_active: boolean
          name: string
          symbol: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_type?: string
          exchange?: string | null
          is_active?: boolean
          name: string
          symbol: string
          updated_at?: string
        }
        Update: {
          asset_type?: string
          exchange?: string | null
          is_active?: boolean
          name?: string
          symbol?: string
          updated_at?: string
        }
        Relationships: []
      }
      target_checks: {
        Row: {
          attempted_at: string | null
          attempts: number
          completed_at: string | null
          due_at: string
          http_status: number | null
          lease: string | null
          material_at: string | null
          priority_run: boolean
          sample_date: string | null
          sample_mean: number | null
          status: string
          symbol: string
          ticket: string | null
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string | null
          attempts?: number
          completed_at?: string | null
          due_at?: string
          http_status?: number | null
          lease?: string | null
          material_at?: string | null
          priority_run?: boolean
          sample_date?: string | null
          sample_mean?: number | null
          status?: string
          symbol: string
          ticket?: string | null
        }
        Update: {
          attempted_at?: string | null
          attempts?: number
          completed_at?: string | null
          due_at?: string
          http_status?: number | null
          lease?: string | null
          material_at?: string | null
          priority_run?: boolean
          sample_date?: string | null
          sample_mean?: number | null
          status?: string
          symbol?: string
          ticket?: string | null
        }
        Relationships: []
      }
      target_consensus: {
        Row: {
          analysts: number
          fetched_at: string
          high: number | null
          low: number | null
          mean: number
          symbol: string
        }
        ComputedFields: never
        Insert: {
          analysts: number
          fetched_at: string
          high?: number | null
          low?: number | null
          mean: number
          symbol: string
        }
        Update: {
          analysts?: number
          fetched_at?: string
          high?: number | null
          low?: number | null
          mean?: number
          symbol?: string
        }
        Relationships: []
      }
      technicals: {
        Row: {
          avg_volume: number | null
          change_pct: number | null
          fifty_two_week_high: number | null
          fifty_two_week_low: number | null
          macd_hist: number | null
          macd_prev_hist: number | null
          market_cap: number | null
          price: number | null
          rsi_14: number | null
          sma_200: number | null
          sma_200_prev: number | null
          sma_50: number | null
          sma_50_prev: number | null
          symbol: string
          technical_score: number | null
          updated_at: string
          volume: number | null
          volume_score: number | null
        }
        ComputedFields: never
        Insert: {
          avg_volume?: number | null
          change_pct?: number | null
          fifty_two_week_high?: number | null
          fifty_two_week_low?: number | null
          macd_hist?: number | null
          macd_prev_hist?: number | null
          market_cap?: number | null
          price?: number | null
          rsi_14?: number | null
          sma_200?: number | null
          sma_200_prev?: number | null
          sma_50?: number | null
          sma_50_prev?: number | null
          symbol: string
          technical_score?: number | null
          updated_at?: string
          volume?: number | null
          volume_score?: number | null
        }
        Update: {
          avg_volume?: number | null
          change_pct?: number | null
          fifty_two_week_high?: number | null
          fifty_two_week_low?: number | null
          macd_hist?: number | null
          macd_prev_hist?: number | null
          market_cap?: number | null
          price?: number | null
          rsi_14?: number | null
          sma_200?: number | null
          sma_200_prev?: number | null
          sma_50?: number | null
          sma_50_prev?: number | null
          symbol?: string
          technical_score?: number | null
          updated_at?: string
          volume?: number | null
          volume_score?: number | null
        }
        Relationships: []
      }
      treasury_yield_cache: {
        Row: {
          id: string
          observation_date: string
          rate: number
          refreshed_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          id: string
          observation_date: string
          rate: number
          refreshed_at: string
          source: string
        }
        Update: {
          id?: string
          observation_date?: string
          rate?: number
          refreshed_at?: string
          source?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      validation_calls: {
        Row: {
          feed: string
          requested: string
        }
        ComputedFields: never
        Insert: {
          feed: string
          requested: string
        }
        Update: {
          feed?: string
          requested?: string
        }
        Relationships: []
      }
      validation_inputs: {
        Row: {
          forecast: Json | null
          forecast_at: string | null
          invalidated_at: string | null
          monthly: Json | null
          monthly_at: string | null
          peer: Json | null
          peer_at: string | null
          roster: Json | null
          roster_at: string | null
          ticker: string
        }
        ComputedFields: never
        Insert: {
          forecast?: Json | null
          forecast_at?: string | null
          invalidated_at?: string | null
          monthly?: Json | null
          monthly_at?: string | null
          peer?: Json | null
          peer_at?: string | null
          roster?: Json | null
          roster_at?: string | null
          ticker: string
        }
        Update: {
          forecast?: Json | null
          forecast_at?: string | null
          invalidated_at?: string | null
          monthly?: Json | null
          monthly_at?: string | null
          peer?: Json | null
          peer_at?: string | null
          roster?: Json | null
          roster_at?: string | null
          ticker?: string
        }
        Relationships: []
      }
      valuation_reviews: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          approved_fair_value: number | null
          engine_version: string | null
          fair_value: number | null
          flagged_at: string
          price: number | null
          reason: string | null
          status: string
          ticker: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          approved_fair_value?: number | null
          engine_version?: string | null
          fair_value?: number | null
          flagged_at?: string
          price?: number | null
          reason?: string | null
          status?: string
          ticker: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          approved_fair_value?: number | null
          engine_version?: string | null
          fair_value?: number | null
          flagged_at?: string
          price?: number | null
          reason?: string | null
          status?: string
          ticker?: string
        }
        Relationships: []
      }
      valuations: {
        Row: {
          as_of: string
          inputs_hash: string
          result: NonNullable<Json>
          ticker: string
        }
        ComputedFields: never
        Insert: {
          as_of?: string
          inputs_hash: string
          result: NonNullable<Json>
          ticker: string
        }
        Update: {
          as_of?: string
          inputs_hash?: string
          result?: NonNullable<Json>
          ticker?: string
        }
        Relationships: []
      }
    }
    Views: {
      screener_view: {
        Row: {
          asset_type: string | null
          avg_volume: number | null
          change_pct: number | null
          combined_score: number | null
          debt_to_equity: number | null
          dividend_yield: number | null
          eps: number | null
          eps_beat_streak: number | null
          eps_miss_streak: number | null
          exchange: string | null
          fcf_growth: number | null
          fifty_two_week_high: number | null
          fifty_two_week_low: number | null
          forward_pe: number | null
          fundamental_score: number | null
          macd_hist: number | null
          macd_prev_hist: number | null
          market_cap: number | null
          name: string | null
          pe_ratio: number | null
          price: number | null
          profit_margins: number | null
          revenue_growth: number | null
          rsi_14: number | null
          sector: string | null
          sector_avg_pe: number | null
          sma_200: number | null
          sma_200_prev: number | null
          sma_50: number | null
          sma_50_prev: number | null
          symbol: string | null
          technical_score: number | null
          volume: number | null
          volume_score: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      target_validation: {
        Row: {
          analysts: number | null
          attempted_at: string | null
          attempts: number | null
          comparison: string | null
          completed_at: string | null
          consensus: number | null
          fetched_at: string | null
          fundamentals_updated: string | null
          gap_pct: number | null
          http_status: number | null
          quote_updated: string | null
          sample_date: string | null
          sample_gap_pct: number | null
          status: string | null
          stock_analysis: number | null
          symbol: string | null
          target: number | null
          valued_at: string | null
          version: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      claim_validation_call: { Args: { provider: string }; Returns: boolean }
      dispatch_target_check: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      listing_instrument: {
        Args: { label: string; supplied: string }
        Returns: string
      }
      record_target_news: { Args: { events: Json }; Returns: number }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
