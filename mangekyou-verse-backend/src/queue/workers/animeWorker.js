const { Worker } = require('bullmq');
const axios = require('axios');
const redisConnection = require('../redis');
const { PrismaClient } = require('@prisma/client');
const { slugify } = require('../../utils/slugify');

const prisma = new PrismaClient();

const JIKAN_BASE_URL = 'https://api.jikan.moe/v4';

const worker = new Worker('ingest-anime-queue', async job => {
  const { mal_id } = job.data;
  console.log(`[Worker] Processing Anime ID: ${mal_id}`);
  
  try {
    const response = await axios.get(`${JIKAN_BASE_URL}/anime/${mal_id}/full`);
    const data = response.data.data;
    
    // Normalize Data
    const title = data.title;
    const englishTitle = data.title_english || null;
    const nativeTitle = data.title_japanese || null;
    const synopsis = data.synopsis || '';
    const posterUrl = data.images?.webp?.large_image_url || data.images?.jpg?.large_image_url || null;
    let fallbackBannerUrl = null; // Could manually fetch from anilist later
    
    const score = data.score || 0;
    const popularity = data.members || 0; // use members for popularity sorting
    const totalEpisodes = data.episodes || null;
    const releaseYear = data.year || null;
    const releaseSeason = data.season || null;
    
    let status = 'FINISHED';
    if (data.status === 'Currently Airing') status = 'AIRING';
    if (data.status === 'Not yet aired') status = 'UPCOMING';
    
    let baseSlug = slugify(englishTitle || title);
    if (!baseSlug) baseSlug = `anime-${mal_id}`;
    let slug = baseSlug;

    // Check unique slug explicitly, if taken append mal_id
    const existingSlug = await prisma.show.findUnique({ where: { slug } });
    if (existingSlug && existingSlug.externalId !== mal_id.toString()) {
        slug = `${baseSlug}-${mal_id}`;
    }
    
    // Process Genres & Studios
    const genres = (data.genres || []).map(g => ({
      where: { name: g.name },
      create: { name: g.name }
    }));
    
    const studios = (data.studios || []).map(s => ({
      where: { name: s.name },
      create: { name: s.name }
    }));

    // Perform the Upsert
    const show = await prisma.show.upsert({
      where: { slug: slug },
      update: {
        score,
        popularity,
        status,
        totalEpisodes,
        posterUrl,
      },
      create: {
        slug,
        title,
        englishTitle,
        nativeTitle,
        synopsis,
        type: 'ANIME',
        status,
        posterUrl,
        bannerUrl: fallbackBannerUrl,
        score,
        popularity,
        totalEpisodes,
        releaseYear,
        releaseSeason,
      }
    });

    console.log(`[Worker] successfully inserted/updated: ${title}`);
    
    // Assign genres to ShowGenre join table
    if (genres.length > 0) {
      for (const g of (data.genres || [])) {
        const genreRecord = await prisma.genre.upsert({
          where: { name: g.name },
          update: {},
          create: { name: g.name }
        });
        await prisma.showGenre.upsert({
          where: { showId_genreId: { showId: show.id, genreId: genreRecord.id } },
          update: {},
          create: { showId: show.id, genreId: genreRecord.id }
        });
      }
    }
    
    // Assign studios to ShowStudio join table
    if (studios.length > 0) {
      for (const s of (data.studios || [])) {
        const studioRecord = await prisma.studio.upsert({
          where: { name: s.name },
          update: {},
          create: { name: s.name }
        });
        await prisma.showStudio.upsert({
          where: { showId_studioId: { showId: show.id, studioId: studioRecord.id } },
          update: {},
          create: { showId: show.id, studioId: studioRecord.id }
        });
      }
    }

  } catch (error) {
    if (error.response && error.response.status === 429) {
      console.error(`[Worker] Rate limited by Jikan on ID ${mal_id}. Throwing to retry...`);
      throw error; // Let BullMQ retry
    }
    console.error(`[Worker] Failed parsing Anime ID ${mal_id}:`, error.message);
    // Don't throw for 404s, just accept it
    if (error.response && error.response.status === 404) return;
    throw error;
  }
}, { 
  connection: redisConnection,
  limiter: { 
    max: 1, 
    duration: 1000 // Jikan allows only 1 request per second without 429s
  }
});

worker.on('completed', job => {
  console.log(`[Queue] Job completed for anime with ID ${job.data.mal_id}`);
});

worker.on('failed', (job, err) => {
  console.log(`[Queue] Job failed for ID ${job.data.mal_id} with error ${err.message}`);
});

module.exports = { worker };
