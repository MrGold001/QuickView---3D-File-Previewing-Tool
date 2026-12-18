export const aiProviders = {
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  claude: { name: 'Claude', url: 'https://claude.ai/new' },
  gemini: { name: 'Gemini', url: 'https://gemini.google.com/app' },
  copilot: { name: 'Microsoft Copilot', url: 'https://copilot.microsoft.com/' },
  perplexity: { name: 'Perplexity', url: 'https://www.perplexity.ai/' },
};

const storageKey = 'quicklook.ai-provider';

export function readAiProvider() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (Object.hasOwn(aiProviders, saved)) return saved;
  } catch {
    // The chooser still works when local storage is unavailable.
  }
  return 'chatgpt';
}

export function saveAiProvider(provider) {
  try {
    localStorage.setItem(storageKey, provider);
  } catch {
    // The choice can still be used for this visit.
  }
}
