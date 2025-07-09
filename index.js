const { MongoClient, ServerApiVersion } = require("mongodb");
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Kacha Bazar Tracker is running..");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.ud5pys3.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

// JWT

const jwt = require("jsonwebtoken");

const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader)
    return res.status(401).send({ error: "Unauthorized access" });

  const token = authHeader.split(" ")[1];
  console.log("JWT token:", token);

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).send({ error: "Forbidden" });
    req.user = decoded;
    next();
  });
};
// your JWT secret
const jwtSecret = process.env.JWT_SECRET;

// Create a token and send it to client
app.post("/jwt", (req, res) => {
  const user = req.body;
  const token = jwt.sign(user, jwtSecret, { expiresIn: "7d" });
  res.send({ token });
});

async function run() {
  try {
    const usersCollection = client.db("kachaBazarDB").collection("users");

    app.post("/users", async (req, res) => {
      const user = req.body;
      if (!user.email)
        return res.status(400).send({ error: "Email is required" });

      const usersCollection = client.db("kachaBazarDB").collection("users");
      const existingUser = await usersCollection.findOne({ email: user.email });

      if (existingUser) {
        // User already exists → just return token
        const token = jwt.sign({ email: user.email }, jwtSecret, {
          expiresIn: "7d",
        });
        return res.status(200).send({ message: "User already exists", token });
      }

      // New user → insert and return token
      const result = await usersCollection.insertOne(user);
      const token = jwt.sign({ email: user.email }, jwtSecret, {
        expiresIn: "7d",
      });
      res.status(201).send({ result, token });
    });

    // GET /users/:email/role
    app.get("/users/:email/role", async (req, res) => {
      const email = req.params.email;
      const user = await usersCollection.findOne({ email });
      if (!user) return res.status(404).send({ error: "User not found" });
      res.send({ role: user.role || "user" });
    });

    app.get("/users", async (req, res) => {
      const users = await usersCollection.find().toArray();
      res.send(users);
    });

    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();
    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);
