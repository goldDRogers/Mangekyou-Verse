const HiAnime = require('./extractors/HiAnime');
const AnimePahe = require('./extractors/AnimePahe');
const GogoAnime = require('./extractors/GogoAnime');

class StreamRouter {
    constructor() {
        // Order of precedence
        this.providers = [HiAnime, AnimePahe, GogoAnime];
    }

    /**
     * Resolves the first valid streaming link from available providers
     * @param {string} animeTitle 
     * @param {number} episodeNumber 
     * @returns {Promise<Object|null>}
     */
    async getStream(animeTitle, episodeNumber) {
        console.log(`[StreamRouter] Searching for ${animeTitle} Episode ${episodeNumber}...`);
        
        for (const provider of this.providers) {
            try {
                const streamUrl = await provider.extract(animeTitle, episodeNumber);
                
                if (streamUrl) {
                    console.log(`[StreamRouter] Found valid stream via ${provider.name}`);
                    return {
                        provider: provider.name,
                        url: streamUrl
                    };
                }
            } catch (err) {
                console.warn(`[StreamRouter] Provider ${provider.name} failed:`, err.message);
                continue; // Try next provider
            }
        }

        console.error(`[StreamRouter] All providers failed for ${animeTitle} Ep ${episodeNumber}`);
        return null;
    }
}

module.exports = new StreamRouter();
