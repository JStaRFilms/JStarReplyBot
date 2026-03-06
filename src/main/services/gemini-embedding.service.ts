import { GoogleGenerativeAI } from '@google/generative-ai'
import { log } from '../logger'

const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001'

let genAI: GoogleGenerativeAI | null = null

function getGenAI(): GoogleGenerativeAI {
    if (!genAI) {
        const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || ''
        if (!apiKey) {
            throw new Error('Gemini API key is required. Set GEMINI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY in .env.local')
        }

        genAI = new GoogleGenerativeAI(apiKey)
    }

    return genAI
}

function isMissingModelError(error: unknown): boolean {
    const message = String(error).toLowerCase()
    return message.includes('404') || message.includes('not found') || message.includes('is not supported')
}

export function getDefaultEmbeddingModel(): string {
    return process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL
}

export async function embedWithGemini(text: string): Promise<number[]> {
    const configuredModel = getDefaultEmbeddingModel()
    const candidateModels = Array.from(new Set([configuredModel, DEFAULT_EMBEDDING_MODEL]))
    let lastError: unknown = null

    for (const modelName of candidateModels) {
        try {
            const model = getGenAI().getGenerativeModel({ model: modelName })
            const result = await model.embedContent(text)

            if (modelName !== configuredModel) {
                log('WARN', `[Embeddings] Falling back from ${configuredModel} to ${modelName}`)
            }

            return result.embedding.values
        } catch (error) {
            lastError = error

            if (!isMissingModelError(error) || modelName === candidateModels[candidateModels.length - 1]) {
                throw error
            }

            log('WARN', `[Embeddings] Model ${modelName} unavailable, trying ${DEFAULT_EMBEDDING_MODEL}`)
        }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError))
}
