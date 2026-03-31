const express = require('express');
const router = express.Router();
const { searchShows } = require('../services/searchService');

/**
 * @route   GET /api/v1/shows/search
 * @desc    Search for shows with filters (Full Text Search)
 * @access  Public
 */
router.get('/search', async (req, res) => {
    try {
        const { q, type, genre, year, sortBy, page, limit } = req.query;

        const results = await searchShows(q, {
            type,
            genre,
            year,
            sortBy,
            page: parseInt(page) || 1,
            limit: parseInt(limit) || 20
        });

        res.json(results);
    } catch (error) {
        res.status(500).json({ 
            success: false, 
            message: 'Search failed', 
            error: error.message 
        });
    }
});

module.exports = router;
