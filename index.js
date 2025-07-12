const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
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

const usersCollection = client.db("kachaBazarDB").collection("users");
const productsCollection = client.db("kachaBazarDB").collection("products");
const adsCollection = client.db("kachaBazarDB").collection("advertisements");

// JWT token verify
const jwt = require("jsonwebtoken");

const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader)
    return res.status(401).send({ error: "Unauthorized access" });

  const token = authHeader.split(" ")[1];
  // console.log("JWT token:", token);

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

// Middleware to verify admin
const verifyAdmin = async (req, res, next) => {
  const userEmail = req.user.email;
  const user = await usersCollection.findOne({ email: userEmail });
  if (!user || user.role !== "admin") {
    return res.status(403).send({ error: "Forbidden - Admins only" });
  }
  next();
};

async function run() {
  try {
    // GET all products (public route)
    // GET all approved products (with pagination)
    app.get("/products/all", async (req, res) => {
      try {
        const { sort, startDate, endDate, page = 1, limit = 4 } = req.query;

        const filter = { status: "approved" };
        if (startDate && endDate) {
          filter.date = {
            $gte: startDate,
            $lte: endDate,
          };
        }

        const sortOption = {};
        if (sort === "lowToHigh") sortOption.pricePerUnit = 1;
        else if (sort === "highToLow") sortOption.pricePerUnit = -1;

        const skip = (parseInt(page) - 1) * parseInt(limit);

        const [products, total] = await Promise.all([
          productsCollection
            .find(filter)
            .sort(sortOption)
            .skip(skip)
            .limit(parseInt(limit))
            .toArray(),
          productsCollection.countDocuments(filter),
        ]);

        res.send({ products, total });
      } catch (error) {
        res.status(500).send({ error: "Failed to fetch products" });
      }
    });

    // POST /products - Add new product
    app.post("/products", verifyToken, async (req, res) => {
      try {
        const product = req.body;

        // Optional: Validate required fields
        const requiredFields = [
          "email",
          "marketName",
          "marketDescription",
          "date",
          "itemName",
          "image",
          "pricePerUnit",
          "prices",
        ];

        const missingFields = requiredFields.filter((field) => !product[field]);
        if (missingFields.length > 0) {
          return res
            .status(400)
            .send({ error: `Missing fields: ${missingFields.join(", ")}` });
        }

        // Set default values
        product.status = "pending";
        product.createdAt = new Date();

        const result = await productsCollection.insertOne(product);
        res.status(201).send({
          message: "Product added successfully",
          insertedId: result.insertedId,
        });
      } catch (err) {
        console.error("Failed to add product:", err);
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // Get all products
    app.get("/products", verifyToken, async (req, res) => {
      const vendorEmail = req.query.vendor;

      if (req.user.email !== vendorEmail) {
        return res.status(403).send({ error: "Forbidden access" });
      }

      try {
        const products = await productsCollection
          .find({ email: vendorEmail })
          .toArray();
        res.send(products);
      } catch (err) {
        res.status(500).send({ error: "Server error" });
      }
    });

    // GET single product by ID
    app.get("/products/:id", verifyToken, async (req, res) => {
      const { id } = req.params;
      const product = await productsCollection.findOne({
        _id: new ObjectId(id),
      });
      if (!product) return res.status(404).send({ error: "Product not found" });
      res.send(product);
    });

    // DELETE a product by ID
    app.delete("/products/:id", verifyToken, async (req, res) => {
      const id = req.params.id;

      try {
        const result = await productsCollection.deleteOne({
          _id: new ObjectId(id),
        });

        if (result.deletedCount === 1) {
          res.status(200).send({
            message: "Product deleted successfully",
            deletedCount: 1,
          });
        } else {
          res.status(404).send({
            message: "Product not found",
            deletedCount: 0,
          });
        }
      } catch (error) {
        console.error("Delete failed:", error);
        res.status(500).send({ error: "Failed to delete product" });
      }
    });

    // Product update
    app.put("/products/:id", verifyToken, async (req, res) => {
      const id = req.params.id;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ error: "Invalid product ID" });
      }

      const updatedProduct = { ...req.body };
      delete updatedProduct._id;

      try {
        const result = await productsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: updatedProduct }
        );

        if (result.modifiedCount === 1) {
          res.send({ modifiedCount: 1 });
        } else {
          res.status(404).send({ error: "No changes made or not found" });
        }
      } catch (error) {
        console.error("Update error:", error);
        res.status(500).send({ error: "Failed to update" });
      }
    });

    // Add Advertisement
    app.post("/ads", verifyToken, async (req, res) => {
      const ad = req.body;
      ad.status = "pending";
      ad.createdAt = new Date();

      try {
        const result = await adsCollection.insertOne(ad);
        res.status(201).send({ insertedId: result.insertedId });
      } catch (err) {
        res.status(500).send({ error: "Failed to add advertisement" });
      }
    });

    // Get Ads for vendor
    app.get("/ads", verifyToken, async (req, res) => {
      const email = req.query.vendor;
      if (req.user.email !== email)
        return res.status(403).send({ error: "Forbidden" });

      const ads = await adsCollection.find({ email }).toArray();
      res.send(ads);
    });

    // Update Ad
    app.patch("/ads/:id", verifyToken, async (req, res) => {
      const id = req.params.id;
      const updateData = req.body;

      const result = await adsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: updateData }
      );

      res.send({ modifiedCount: result.modifiedCount });
    });

    // Delete Ad
    app.delete("/ads/:id", verifyToken, async (req, res) => {
      const id = req.params.id;
      const result = await adsCollection.deleteOne({ _id: new ObjectId(id) });
      res.send({ deletedCount: result.deletedCount });
    });

    // Adding users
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

    // GET all users (admin only)
    app.get("/users", verifyToken, verifyAdmin, async (req, res) => {
      const users = await usersCollection.find().toArray();
      res.send(users);
    });

    // PATCH user role (admin only)
    app.patch("/users/:id/role", verifyToken, verifyAdmin, async (req, res) => {
      const { id } = req.params;
      const { role } = req.body;
      try {
        const result = await usersCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { role } }
        );
        res.send(result);
      } catch (error) {
        res.status(500).send({ error: "Failed to update role" });
      }
    });

    // GET all products (admin only)
    app.get("/admin/products", verifyToken, verifyAdmin, async (req, res) => {
      try {
        const products = await productsCollection.find().toArray();
        res.send(products);
      } catch (err) {
        res.status(500).send({ error: "Failed to fetch products" });
      }
    });

    // PATCH product approval or rejection
    app.patch(
      "/admin/products/:id",
      verifyToken,
      verifyAdmin,
      async (req, res) => {
        const { id } = req.params;
        const { status, rejectionReason } = req.body;

        const updateDoc = {
          $set: { status },
        };

        if (status === "rejected") {
          updateDoc.$set.rejectionReason =
            rejectionReason || "No feedback provided";
        }

        const result = await productsCollection.updateOne(
          { _id: new ObjectId(id) },
          updateDoc
        );

        res.send(result);
      }
    );

    // DELETE a product
    app.delete(
      "/admin/products/:id",
      verifyToken,
      verifyAdmin,
      async (req, res) => {
        const { id } = req.params;
        const result = await productsCollection.deleteOne({
          _id: new ObjectId(id),
        });
        res.send(result);
      }
    );

    // Get all ads (Admin)
    app.get("/ads/all", verifyToken, verifyAdmin, async (req, res) => {
      const ads = await adsCollection.find().toArray();
      res.send(ads);
    });

    // Update ad status
    app.patch("/ads/status/:id", verifyToken, verifyAdmin, async (req, res) => {
      const { id } = req.params;
      const { status } = req.body;
      const result = await adsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status } }
      );
      res.send(result);
    });

    // Delete ad
    app.delete("/ads/:id", verifyToken, verifyAdmin, async (req, res) => {
      const { id } = req.params;
      const result = await adsCollection.deleteOne({ _id: new ObjectId(id) });
      res.send(result);
    });

    // GET approved products (limit 6)
    app.get("/approved-products", async (req, res) => {
      try {
        const products = await productsCollection
          .find({ status: "approved" })
          .sort({ date: -1 })
          .limit(6)
          .toArray();
        res.send(products);
      } catch (error) {
        res.status(500).send({ error: "Failed to fetch approved products" });
      }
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
