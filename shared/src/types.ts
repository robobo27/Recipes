export type UnitDisplayMode = 'dual' | 'us' | 'metric';

export type SourceType = 'manual' | 'photo' | 'url' | 'youtube' | 'text';

export interface Ingredient {
  id: string;
  name: string;
  usQty?: number | null;
  usUnit?: string | null;
  usText?: string | null;
  metricQty?: number | null;
  metricUnit?: string | null;
  metricText?: string | null;
  prepNote?: string | null;
  rawText?: string | null;
}

export interface RecipeStep {
  id: string;
  number: number;
  text: string;
  durationMinutes?: number | null;
  temperature?: string | null;
}

export interface DiagramOperation {
  id: string;
  col: number;
  rowStart: number;
  rowSpan: number;
  label: string;
  temperature?: string | null;
  duration?: string | null;
  stepNumber?: number | null;
}

export interface RecipeDiagram {
  prepHeaders: string[];
  columnCount: number;
  operations: DiagramOperation[];
}

export type DiagramGridCell =
  | {
      kind: 'operation';
      row: number;
      col: number;
      rowSpan: number;
      colSpan: 1;
      operation: DiagramOperation;
    }
  | {
      kind: 'spacer';
      row: number;
      col: number;
      rowSpan: number;
      colSpan: number;
    };

export interface Recipe {
  id: string;
  title: string;
  description?: string | null;
  servings: number;
  yieldText?: string | null;
  prepTimeMinutes?: number | null;
  cookTimeMinutes?: number | null;
  totalTimeMinutes?: number | null;
  sourceType: SourceType;
  sourceUrl?: string | null;
  sourceAuthor?: string | null;
  imageUrl?: string | null;
  tags: string[];
  ingredients: Ingredient[];
  steps: RecipeStep[];
  diagram: RecipeDiagram;
  notes?: string | null;
  isFavorite?: boolean;
  aiUsage?: AIUsageSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeSummary {
  id: string;
  title: string;
  description?: string | null;
  servings: number;
  yieldText?: string | null;
  prepTimeMinutes?: number | null;
  cookTimeMinutes?: number | null;
  totalTimeMinutes?: number | null;
  sourceType: SourceType;
  sourceUrl?: string | null;
  imageUrl?: string | null;
  tags: string[];
  ingredientCount: number;
  stepCount: number;
  isFavorite?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type RecipeSortOption =
  | 'updated_desc'
  | 'created_desc'
  | 'title_asc'
  | 'title_desc'
  | 'time_asc'
  | 'ingredients_asc'
  | 'servings_desc';

export type AIProviderId = 'gemini' | 'ollama';
export type ImportProviderChoice = AIProviderId | 'scraper';

export interface AIUsageSummary {
  provider: ImportProviderChoice;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  thinkingTokens?: number | null;
  cacheReadTokens?: number | null;
  totalTokens?: number | null;
  credits?: number | null;
  estimatedCostUsd?: number | null;
  durationMs?: number | null;
  note?: string | null;
}
export type GeminiAuthMode = 'api_key' | 'google_oauth';

export interface GoogleOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  email?: string;
  name?: string;
  picture?: string;
}

export interface AISettings {
  defaultProvider: AIProviderId;
  geminiAuthMode: GeminiAuthMode;
  geminiApiKey: string;
  geminiModel: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  googleOAuthTokens?: GoogleOAuthTokens | null;
  ollamaBaseUrl: string;
  ollamaApiKey: string;
  ollamaModel: string;
}

export interface PublicAISettings {
  defaultProvider: AIProviderId;
  geminiAuthMode: GeminiAuthMode;
  hasGeminiApiKey: boolean;
  geminiKeyHint?: string;
  geminiModel: string;
  googleClientId: string;
  hasGoogleClientSecret: boolean;
  googleRedirectUri: string;
  googleConnected: boolean;
  googleEmail?: string;
  googleName?: string;
  googlePicture?: string;
  ollamaBaseUrl: string;
  hasOllamaApiKey: boolean;
  ollamaKeyHint?: string;
  ollamaModel: string;
}

export type ImportJobStatus =
  | 'queued'
  | 'fetching'
  | 'analyzing'
  | 'saving'
  | 'completed'
  | 'failed';

export interface ImportJob {
  id: string;
  status: ImportJobStatus;
  stage: string;
  provider: ImportProviderChoice;
  sourceType: SourceType;
  recipeId?: string | null;
  error?: string | null;
  aiUsage?: AIUsageSummary | null;
  logs: string[];
  createdAt: string;
  updatedAt: string;
}
