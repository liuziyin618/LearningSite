export async function assistantConfig() {
  return { key: process.env.DEEPSEEK_API_KEY?.trim(), url: process.env.DEEPSEEK_API_URL?.trim() };
}

export async function printConfig() {
  return { url: process.env.MATH_PRINT_AGENT_URL, token: process.env.MATH_PRINT_AGENT_TOKEN };
}
