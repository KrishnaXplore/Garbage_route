// app.js (drop-in replacement - UMD/browser friendly)
// Requires: global mapboxgl, turf, React, ReactDOM (your HTML already includes these)

const App = () => {
    const [map, setMap] = React.useState(null);
    const [dustbins, setDustbins] = React.useState([]);
    const [markers, setMarkers] = React.useState([]);
    const [selectedRegion, setSelectedRegion] = React.useState('South Mumbai');
    const [routeData, setRouteData] = React.useState(null);
    const [animationState, setAnimationState] = React.useState('idle'); // idle, running, finished
    const [isLoading, setIsLoading] = React.useState(false);
    const [message, setMessage] = React.useState('Select a region to begin.');

    const regions = ["South Mumbai", "Western Suburbs", "Central Suburbs", "Harbour Suburbs"];
    const truckMarkerRef = React.useRef(null);
    const animationFrameRef = React.useRef(null);
    const animationStartRef = React.useRef(null);

    // Bounding boxes
    const regionBounds = {
        "South Mumbai": new mapboxgl.LngLatBounds([72.80, 18.90], [72.85, 19.00]),
        "Western Suburbs": new mapboxgl.LngLatBounds([72.78, 19.02], [72.90, 19.28]),
        "Central Suburbs": new mapboxgl.LngLatBounds([72.83, 19.01], [72.93, 19.14]),
        "Harbour Suburbs": new mapboxgl.LngLatBounds([72.88, 19.03], [73.02, 19.08])
    };

    // --- 1. Initialize map
    React.useEffect(() => {
        fetch('/api/mapbox-key')
            .then(res => res.json())
            .then(data => {
                mapboxgl.accessToken = data.key;
                const mapInstance = new mapboxgl.Map({
                    container: 'map',
                    style: 'mapbox://styles/mapbox/streets-v12',
                    center: [72.8777, 19.0760],
                    zoom: 10
                });

                mapInstance.on('load', () => {
                    console.log('[map] loaded');
                    if (!mapInstance.getSource('complaints')) {
                        mapInstance.addSource('complaints', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
                        mapInstance.addLayer({
                            id: 'complaints-layer',
                            type: 'circle',
                            source: 'complaints',
                            paint: { 'circle-radius': 6, 'circle-color': '#ff0000' }
                        });
                    }
                    setMap(mapInstance);
                });

                mapInstance.on('error', (e) => console.error('[map] error:', e));
            })
            .catch(err => console.error("Failed to fetch mapbox key", err));
    }, []);

    // --- 2. Fetch complaints and zoom on region change
    React.useEffect(() => {
        if (!map) return;
        resetUI(false); // don't clear message
        setMessage(`Fetching dustbins for ${selectedRegion}...`);
        try {
            map.fitBounds(regionBounds[selectedRegion], { padding: 40, duration: 1000 });
        } catch (e) {}

        fetch(`/api/complaints/${selectedRegion}`)
            .then(res => res.json())
            .then(data => {
                setDustbins(data || []);
                setMessage(`${(data || []).length} dustbins loaded for ${selectedRegion}.`);

                if (map && map.getSource && map.getSource('complaints')) {
                    const geojson = {
                        type: 'FeatureCollection',
                        features: (data || []).map(c => ({
                            type: 'Feature',
                            geometry: c.location,
                            properties: { title: c.title }
                        }))
                    };
                    try { map.getSource('complaints').setData(geojson); } catch (err) { console.warn('[map] setData complaints failed', err); }
                }
            })
            .catch(err => {
                console.error(err);
                setMessage(`Could not fetch data for ${selectedRegion}.`);
            });
    }, [map, selectedRegion]);

    // --- 3. Render initial dustbin markers
    React.useEffect(() => {
        if (!map) return;
        if (dustbins.length === 0 || routeData) return; 

        (markers || []).forEach(m => { try { m.remove(); } catch (e) {} });
        const newMarkers = dustbins.map(bin => {
            try {
                return new mapboxgl.Marker()
                    .setLngLat(bin.location.coordinates)
                    .setPopup(new mapboxgl.Popup().setText(bin.title))
                    .addTo(map);
            } catch (err) {
                console.error('Marker create failed', err);
                return null;
            }
        }).filter(Boolean);
        setMarkers(newMarkers);
    }, [map, dustbins, routeData]);

    // --- 4. Generate route handler
    const handleGenerateRoute = () => {
        if (!selectedRegion || dustbins.length === 0) {
            setMessage('No dustbins or region selected.');
            return;
        }
        setIsLoading(true);
        setMessage(`Calculating optimal route for ${selectedRegion}...`);

        fetch('/api/optimize-route', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ region: selectedRegion })
        })
            .then(res => res.ok ? res.json() : res.json().then(err => Promise.reject(err)))
            .then(data => {
                console.log('[route] data received', data);
                setRouteData(data);
                drawInitialRoute(data.route, data.geometry);
                setMessage('Route calculated. Ready for live tracking.');
            })
            .catch(err => {
                console.error('[route] error', err);
                setMessage(`Error: ${err.message || 'Failed to compute route'}`);
            })
            .finally(() => setIsLoading(false));
    };

    // --- 5. Start tracking
    const startTracking = () => {
        if (!routeData || animationState === 'running' || !map) return;

        if (!truckMarkerRef.current) {
            const container = document.createElement('div');
            container.className = 'truck-marker-container';
            const inner = document.createElement('div');
            inner.className = 'truck-marker';
            inner.style.transformOrigin = '50% 50%';
            container.appendChild(inner);

            try {
                truckMarkerRef.current = new mapboxgl.Marker(container)
                    .setLngLat(routeData.geometry.coordinates[0])
                    .addTo(map);
            } catch (err) {
                console.error('Failed to create truck marker', err);
                setMessage('Could not create truck marker.');
                return;
            }
        }

        setMessage("Moving to start point...");
        try {
            map.flyTo({
                center: routeData.geometry.coordinates[0],
                zoom: 10,
                speed: 1.5,
                curve: 1,
                easing(t) { return t; }
            });
        } catch (e) { console.warn('flyTo failed', e); }

        if (animationFrameRef.current) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
        }
        animationStartRef.current = null;

        map.once('moveend', () => {
            setAnimationState('running');
            setMessage("Tracking in progress...");
            animationFrameRef.current = requestAnimationFrame(animateTruck);
        });
    };

    // --- 6. Reset UI ---
    const resetUI = (clearMessage = true) => {
        if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
        animationStartRef.current = null;
        setAnimationState('idle');
        setRouteData(null);
        if (truckMarkerRef.current) {
            try { truckMarkerRef.current.remove(); } catch (e) {}
            truckMarkerRef.current = null;
        }
        if (map) {
            try {
                if (map.getSource && map.getSource('upcoming-route')) {
                    if (map.getLayer && map.getLayer('upcoming-route')) map.removeLayer('upcoming-route');
                    map.removeSource('upcoming-route');
                }
                if (map.getSource && map.getSource('covered-route')) {
                    if (map.getLayer && map.getLayer('covered-route')) map.removeLayer('covered-route');
                    map.removeSource('covered-route');
                }
            } catch (err) { console.warn('resetUI remove layers error', err); }
        }
        if (clearMessage) setMessage('Select a region to begin.');
    };

    // --- 7. Animate Truck (smooth distance-based) ---
    const animateTruck = (timestamp) => {
        try {
            if (!routeData || !map || !truckMarkerRef.current) {
                setMessage('Missing route/map/marker for animation.');
                setAnimationState('idle');
                return;
            }

            if (!animationStartRef.current) animationStartRef.current = timestamp;
            const elapsed = (timestamp - animationStartRef.current) / 1000; // seconds

            const speed = 700; // meters per second
            const coords = routeData.geometry.coordinates;

            // compute cumulative distances
            let totalDistance = 0;
            const distances = [0];
            for (let i = 1; i < coords.length; i++) {
                const d = turf.distance(turf.point(coords[i - 1]), turf.point(coords[i]), { units: 'meters' });
                totalDistance += d;
                distances.push(totalDistance);
            }

            const traveled = Math.min(elapsed * speed, totalDistance);
            let segmentIndex = distances.findIndex(d => d >= traveled);
            if (segmentIndex < 1) segmentIndex = 1;

            const segmentStart = coords[segmentIndex - 1];
            const segmentEnd = coords[segmentIndex];
            const segmentDist = distances[segmentIndex] - distances[segmentIndex - 1];
            const t = segmentDist > 0 ? (traveled - distances[segmentIndex - 1]) / segmentDist : 0;

            const lng = segmentStart[0] + (segmentEnd[0] - segmentStart[0]) * t;
            const lat = segmentStart[1] + (segmentEnd[1] - segmentStart[1]) * t;
            const truckPosition = [lng, lat];

            truckMarkerRef.current.setLngLat(truckPosition);

            try {
                const inner = truckMarkerRef.current.getElement().querySelector('.truck-marker') || truckMarkerRef.current.getElement();
                const bearing = turf.bearing(turf.point(segmentStart), turf.point(segmentEnd));
                inner.style.transform = `rotate(${bearing}deg)`;
            } catch (err) {}

            try {
                const coveredPath = { type: 'LineString', coordinates: coords.slice(0, segmentIndex).concat([truckPosition]) };
                const upcomingPath = { type: 'LineString', coordinates: [truckPosition].concat(coords.slice(segmentIndex)) };
                if (map.getSource('covered-route')) map.getSource('covered-route').setData(coveredPath);
                if (map.getSource('upcoming-route')) map.getSource('upcoming-route').setData(upcomingPath);
            } catch (err) {}

            if (traveled < totalDistance) {
                animationFrameRef.current = requestAnimationFrame(animateTruck);
            } else {
                setAnimationState('finished');
                setMessage('Route finished!');
                try {
                    if (map.getSource('covered-route')) map.getSource('covered-route').setData(routeData.geometry);
                    if (map.getSource('upcoming-route')) map.getSource('upcoming-route').setData({ type: 'LineString', coordinates: [] });
                } catch (e) {}
            }

        } catch (err) {
            console.error('animateTruck error:', err);
            setMessage('Animation error: ' + (err && err.message ? err.message : 'unknown'));
            setAnimationState('idle');
            if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
        }
    };

    // --- 8. drawInitialRoute ---
    const drawInitialRoute = (orderedStops, fullGeometry) => {
        if (!map) { console.warn('drawInitialRoute: map missing'); return; }

        markers.forEach(marker => { try { marker.remove(); } catch (e) {} });
        const newMarkers = orderedStops.map((point, index) => {
            if (index === 0) {
                try {
                    return new mapboxgl.Marker({ color: '#4285F4' })
                        .setLngLat(point.location.coordinates)
                        .setPopup(new mapboxgl.Popup().setText(`DEPOT: ${point.name}`))
                        .addTo(map);
                } catch (e) { console.warn('depot marker failed', e); return null; }
            }
            if (index === orderedStops.length - 1) return null;
            const el = document.createElement('div');
            el.className = 'marker';
            el.innerText = index;
            try {
                return new mapboxgl.Marker(el)
                    .setLngLat(point.location.coordinates)
                    .setPopup(new mapboxgl.Popup().setText(point.title))
                    .addTo(map);
            } catch (e) { console.warn('stop marker failed', e); return null; }
        }).filter(Boolean);
        setMarkers(newMarkers);

        try {
            if (map.getSource && map.getSource('covered-route')) {
                map.getSource('covered-route').setData({ type: 'LineString', coordinates: [] });
            } else {
                map.addSource('covered-route', { type: 'geojson', data: { type: 'LineString', coordinates: [] } });
                map.addLayer({
                    id: 'covered-route',
                    type: 'line',
                    source: 'covered-route',
                    paint: { 'line-color': '#28a745', 'line-width': 6, 'line-opacity': 0.9 }
                });
            }
        } catch (err) { console.warn('covered-route setup failed', err); }

        try {
            if (map.getSource && map.getSource('upcoming-route')) {
                map.getSource('upcoming-route').setData(fullGeometry);
            } else {
                map.addSource('upcoming-route', { type: 'geojson', data: fullGeometry });
                map.addLayer({
                    id: 'upcoming-route',
                    type: 'line',
                    source: 'upcoming-route',
                    paint: { 'line-color': '#007cff', 'line-width': 6, 'line-opacity': 0.9 }
                });
            }
        } catch (err) { console.warn('upcoming-route setup failed', err); }
    };

    // --- UI render ---
    return (
        <React.Fragment>
            <header className="header">
                <h1>Mumbai Waste Collection Live Tracking</h1>
                <div className="controls">
                    <div className="select-group">
                        <label htmlFor="region-select">Select Collection Region</label>
                        <select id="region-select" value={selectedRegion} onChange={e => setSelectedRegion(e.target.value)} disabled={animationState === 'running'}>
                            {regions.map(r => <option key={r} value={r}>{r}</option>)}
                        </select>
                    </div>
                    {animationState === 'idle' && <button onClick={handleGenerateRoute} disabled={isLoading || dustbins.length === 0}>Generate Route</button>}
                    {routeData && animationState === 'idle' && <button className="start-btn" onClick={startTracking}>Start Live Tracking</button>}
                    {(animationState === 'running' || animationState === 'finished') && <button className="reset-btn" onClick={() => resetUI(true)}>Reset</button>}
                    <p id="status-message">{message}</p>
                </div>
            </header>
            <div id="map" style={{ flexGrow: 1, minHeight: '500px' }}></div>
        </React.Fragment>
    );
};

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
