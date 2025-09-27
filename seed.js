const mongoose = require('mongoose');
require('dotenv').config();

// Add a 'region' field to our schemas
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

// Data is now categorized by region
const sampleComplaints = [
    // South Mumbai
    { title: "Bin near Gateway of India", region: "South Mumbai", location: { coordinates: [72.8347, 18.9220] } },
    { title: "Marine Drive Promenade bin", region: "South Mumbai", location: { coordinates: [72.8239, 18.9432] } },
    { title: "Crawford Market waste", region: "South Mumbai", location: { coordinates: [72.8355, 18.9486] } },
    { title: "Colaba Causeway market", region: "South Mumbai", location: { coordinates: [72.8328, 18.9163] } },
    { title: "Haji Ali Dargah junction", region: "South Mumbai", location: { coordinates: [72.8122, 18.9830] } },

    // Central Suburbs
    { title: "Bin at Dadar Flower Market", region: "Central Suburbs", location: { coordinates: [72.8422, 19.0185] } },
    { title: "Siddhivinayak Temple area", region: "Central Suburbs", location: { coordinates: [72.8310, 19.0171] } },
    { title: "Powai Lake promenade", region: "Central Suburbs", location: { coordinates: [72.9120, 19.1232] } },
    { title: "IIT Bombay campus bin", region: "Central Suburbs", location: { coordinates: [72.9157, 19.1330] } },
    { title: "Ghatkopar (East) market", region: "Central Suburbs", location: { coordinates: [72.9112, 19.0858] } },

    // Harbour Suburbs
    { title: "Chembur Station area", region: "Harbour Suburbs", location: { coordinates: [72.9013, 19.0631] } },
    { title: "Vashi, Navi Mumbai, near station", region: "Harbour Suburbs", location: { coordinates: [73.0016, 19.0725] } },
    { title: "Kurla (LTT) Terminus Area", region: "Harbour Suburbs", location: { coordinates: [72.8887, 19.0658] } },

    // Western Suburbs
    { title: "Bandra-Worli Sea Link viewpoint", region: "Western Suburbs", location: { coordinates: [72.8169, 19.0284] } },
    { title: "Linking Road, Bandra shopping street", region: "Western Suburbs", location: { coordinates: [72.8329, 19.0634] } },
    { title: "Juhu Beach entrance bin", region: "Western Suburbs", location: { coordinates: [72.8267, 19.0988] } },
    { title: "Andheri Station (West) market", region: "Western Suburbs", location: { coordinates: [72.8443, 19.1197] } },
    { title: "Lokhandwala Complex, Andheri", region: "Western Suburbs", location: { coordinates: [72.8285, 19.1332] } },
    { title: "Goregaon Film City entrance", region: "Western Suburbs", location: { coordinates: [72.8804, 19.1652] } },
    { title: "Oberoi Mall, Goregaon", region: "Western Suburbs", location: { coordinates: [72.8617, 19.1738] } },
    { title: "Malad, Inorbit Mall area", region: "Western Suburbs", location: { coordinates: [72.8398, 19.1866] } },
    { title: "Aksa Beach, Malad", region: "Western Suburbs", location: { coordinates: [72.7961, 19.1772] } },
    { title: "Borivali National Park entrance", region: "Western Suburbs", location: { coordinates: [72.8590, 19.2294] } },
    { title: "Borivali Station (West) market", region: "Western Suburbs", location: { coordinates: [72.8510, 19.2223] } },
    { title: "Dahisar Check Naka", region: "Western Suburbs", location: { coordinates: [72.8711, 19.2618] } },
];

// One dedicated depot for each region
const sampleDepots = [
    { name: "CSMT Depot (South)", region: "South Mumbai", location: { coordinates: [72.8358, 18.9401] } },
    { name: "Dadar Depot (Central)", region: "Central Suburbs", location: { coordinates: [72.8432, 19.0200] } },
    { name: "Chembur Depot (Harbour)", region: "Harbour Suburbs", location: { coordinates: [72.9013, 19.0631] } },
    { name: "Andheri Depot (West)", region: "Western Suburbs", location: { coordinates: [72.8562, 19.1179] } },
];

const seedDatabase = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("Database connected for seeding.");

        await Complaint.deleteMany({});
        console.log("Old complaint data cleared.");
        await Depot.deleteMany({});
        console.log("Old depot data cleared.");

        await Complaint.insertMany(sampleComplaints);
        console.log(`✅ ${sampleComplaints.length} sample complaints inserted!`);
        await Depot.insertMany(sampleDepots);
        console.log(`✅ ${sampleDepots.length} sample depots inserted!`);

    } catch (err) {
        console.error("❌ Seeding failed:", err.message);
    } finally {
        mongoose.connection.close();
        console.log("Database connection closed.");
    }
};

seedDatabase();