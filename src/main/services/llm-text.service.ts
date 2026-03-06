import { createGroq } from '@ai-sdk/groq'
import { generateText } from 'ai'
import { getSettings } from '../db'
import { log } from '../logger'

let groq: ReturnType<typeof createGroq> | null = null

function getGroq() {
    if (!groq) {
        const apiKey = process.env.GROQ_API_KEY || ''
        if (!apiKey) {
            log('WARN', 'No GROQ_API_KEY found in .env.local')
        } else {
            log('INFO', `Groq API key loaded (${apiKey.substring(0, 8)}...)`)
        }
        groq = createGroq({ apiKey })
    }

    return groq
}

export async function generateModelText(systemPrompt: string, userPrompt: string): Promise<string> {
    const settings = await getSettings()
    const { licenseKey, licenseStatus } = settings

    if (licenseStatus === 'active' && licenseKey) {
        const gatekeeperUrl = process.env.GATEKEEPER_URL || 'http://127.0.0.1:3000/api'

        try {
            const response = await fetch(`${gatekeeperUrl}/chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${licenseKey}`
                },
                body: JSON.stringify({
                    model: 'moonshotai/kimi-k2-instruct-0905',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userPrompt }
                    ]
                })
            })

            if (!response.ok) {
                const errorText = await response.text()
                log('ERROR', `Gatekeeper request failed: ${response.status} - ${errorText}`)
                throw new Error(`Gatekeeper Error: ${response.status}`)
            }

            const data = await response.json()
            return data.text || ''
        } catch (error) {
            log('ERROR', `Gatekeeper call failed: ${error}. Falling back to local Groq.`)
        }
    }

    const result = await generateText({
        model: getGroq()('llama-3.3-70b-versatile') as never,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
    })

    return result.text
}
