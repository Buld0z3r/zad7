require('dotenv').config();
const express = require('express');
const multer = require('multer');
const { BlobServiceClient } = require('@azure/storage-blob');
const { CosmosClient } = require('@azure/cosmos');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;

// Multer in-memory storage
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Azure Blob Storage
const blobServiceClient = BlobServiceClient.fromConnectionString(process.env.AZURE_STORAGE_CONNECTION_STRING);
const containerClient = blobServiceClient.getContainerClient(process.env.BLOB_CONTAINER);

// Cosmos DB
const cosmosClient = new CosmosClient({ endpoint: process.env.COSMOS_ENDPOINT, key: process.env.COSMOS_KEY });
const cosmosContainer = cosmosClient.database(process.env.COSMOS_DB).container(process.env.COSMOS_CONTAINER);

app.use(express.static(path.join(__dirname, 'public')));

// Upload endpoint
app.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).send('NO FILE');

  const id = uuidv4();
  const blobName = `${id}-${req.file.originalname}`;
  const blockBlobClient = containerClient.getBlockBlobClient(blobName);
  await blockBlobClient.upload(req.file.buffer, req.file.size, {
    blobHTTPHeaders: { blobContentType: req.file.mimetype }
  });

  const item = {
    id,
    originalName: req.file.originalname,
    blobName,
    size: req.file.size,
    contentType: req.file.mimetype,
    uploadedAt: new Date().toISOString(),
    blobUrl: blockBlobClient.url,
    uploaderId: req.body.uploaderId || "anonymous"
  };

  await cosmosContainer.items.create(item);
  res.redirect('/thanks.html');
});

// List uploaded files
app.get('/files', async (req, res) => {
  const { resources } = await cosmosContainer.items.query('SELECT * FROM c ORDER BY c.uploadedAt DESC').fetchAll();
  res.json(resources);
});

// Download by redirecting to blob
app.get('/download/:id', async (req, res) => {
  const id = req.params.id;
  const { resource } = await cosmosContainer.item(id, undefined).read();
  if (!resource) return res.status(404).send('Not found');
  res.redirect(resource.blobUrl);
});

app.listen(port, () => console.log(`Running on port ${port}`));
