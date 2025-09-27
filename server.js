const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// --- 1. MIDDLEWARE & STATIC FILES ---
app.use(express.static(__dirname));
app.use(express.json());

// --- 2. DATABASE CONNECTION ---
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('MongoDB Connected...'))
    .catch(err => console.error(err));

// --- 3. MONGOOSE SCHEMAS & MODELS ---
const complaintSchema = new mongoose.Schema({
    title: String,
    region: String,
    location: { type: { type: String, default: 'Point' }, coordinates: [Number] },
    status: { type: String, default: 'Pending' },
});
const depotSchema = new mongoose.Schema({
    name: String,
    region: String,
    location: { type: { type: String, default: 'Point' }, coordinates: [Number] },
});
const Complaint = mongoose.model('Complaint', complaintSchema);
const Depot = mongoose.model('Depot', depotSchema);

// --- 4. API ROUTES ---
app.get('/api/mapbox-key', (req, res) => {
    res.json({ key: process.env.MAPBOX_ACCESS_TOKEN });
});

app.get('/api/complaints/:region', async (req, res) => {
    try {
        const { region } = req.params;
        const complaints = await Complaint.find({ region, status: 'Pending' });
        res.json(complaints);
    } catch (err) { res.status(500).json({ message: 'Error fetching complaints' }) }
});

app.post('/api/optimize-route', async (req, res) => {
    try {
        const { region } = req.body;
        if (!region) return res.status(400).json({ message: 'A region is required.' });
        
        const depot = await Depot.findOne({ region });
        const complaints = await Complaint.find({ region, status: 'Pending' });

        if (!depot) return res.status(404).json({ message: 'Depot not found.' });
        if (complaints.length < 1) return res.status(400).json({ message: 'No pending dustbins in this region.' });

        const locations = [depot, ...complaints];
        const n = locations.length;
        const API_BATCH_LIMIT = 25;

        // --- PART 1: GET DURATION MATRIX WITH BATCHING ---
        const durationMatrix = Array(n).fill(null).map(() => Array(n).fill(0));
        const matrixPromises = [];
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j += API_BATCH_LIMIT - 1) {
                const destinationIndices = [];
                for (let k = j; k < j + API_BATCH_LIMIT - 1 && k < n; k++) destinationIndices.push(k);
                const batchLocations = [locations[i], ...destinationIndices.map(idx => locations[idx])];
                const coordinatesString = batchLocations.map(l => l.location.coordinates.join(',')).join(';');
                const destinationsParam = Array.from({length: destinationIndices.length}, (_, k) => k + 1).join(';');
                const apiUrl = `https://api.mapbox.com/directions-matrix/v1/mapbox/driving/${coordinatesString}?sources=0&destinations=${destinationsParam}&access_token=${process.env.MAPBOX_ACCESS_TOKEN}`;
                
                const promise = fetch(apiUrl)
                    .then(response => response.ok ? response.json() : response.json().then(err => Promise.reject(err)))
                    .then(data => {
                        if (data.code !== 'Ok') throw new Error(`Matrix API Error: ${data.message || data.code}`);
                        data.durations[0].forEach((duration, colIndex) => {
                            const originalDestIndex = destinationIndices[colIndex];
                            if (duration !== null) durationMatrix[i][originalDestIndex] = duration;
                        });
                    });
                matrixPromises.push(promise);
            }
        }
        await Promise.all(matrixPromises);

        // --- PART 2: USE CLARKE & WRIGHT SAVINGS ALGORITHM ---
        const savings = [];
        for (let i = 1; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const savingVal = (durationMatrix[0][i] + durationMatrix[0][j]) - durationMatrix[i][j];
                if (savingVal > 0) savings.push({ i, j, saving: savingVal });
            }
        }
        savings.sort((a, b) => b.saving - a.saving);
        const routes = new Map();
        for (let i = 1; i < n; i++) routes.set(i, [0, i, 0]);
        for (const { i, j } of savings) {
            const routeI = routes.get(i);
            const routeJ = routes.get(j);
            if (routeI && routeJ && routeI !== routeJ && routeI[routeI.length - 2] === i && routeJ[1] === j) {
                const newRoute = routeI.slice(0, -1).concat(routeJ.slice(1));
                newRoute.forEach(nodeIndex => { if (nodeIndex !== 0) routes.set(nodeIndex, newRoute); });
            }
        }
        let finalRouteIndices = [];
        routes.forEach(route => { if (route.length > finalRouteIndices.length) finalRouteIndices = route; });
        if (finalRouteIndices.length === 0 && n > 1) finalRouteIndices = [0, 1, 0];
        const orderedLocations = finalRouteIndices.map(index => locations[index]);

        // --- PART 3: GET ROUTE GEOMETRY & CREATE LIVE PATH ---
        const directionsCoords = orderedLocations.map(l => l.location.coordinates.join(',')).join(';');
        const directionsUrl = `https://api.mapbox.com/directions/v5/mapbox/driving/${directionsCoords}?geometries=geojson&overview=full&steps=true&access_token=${process.env.MAPBOX_ACCESS_TOKEN}`;
        
        const directionsResponse = await fetch(directionsUrl);
        const directionsData = await directionsResponse.json();
        if (directionsData.code !== 'Ok') throw new Error(`Directions API Error: ${directionsData.message || directionsData.code}`);
        
        const route = directionsData.routes[0];
        const routeGeometry = route.geometry;
        let cumulativeTime = 0;
        const livePath = [];
        
        route.legs.forEach(leg => {
            leg.steps.forEach(step => {
                step.geometry.coordinates.forEach(coords => {
                    livePath.push({ coordinates: coords, timestamp: cumulativeTime });
                });
                cumulativeTime += step.duration;
            });
        });
        livePath.push({ coordinates: routeGeometry.coordinates[routeGeometry.coordinates.length - 1], timestamp: cumulativeTime });

        // --- PART 4: SEND RESPONSE ---
        res.json({
            route: orderedLocations,
            geometry: routeGeometry,
            livePath: livePath,
            totalDuration: route.duration
        });

    } catch (error) {
        console.error("ROUTING_ERROR_DETAILS:", error);
        res.status(500).json({ message: error.message || "An unknown server error occurred." });
    }
});

// --- 5. START SERVER ---
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));