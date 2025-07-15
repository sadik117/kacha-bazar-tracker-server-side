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
const watchlistCollection = client.db("kachaBazarDB").collection("watchlist");
const reviewsCollection = client.db("kachaBazarDB").collection("reviews");
const ordersCollection = client.db("kachaBazarDB").collection("orders");
const offersCollection = client.db("kachaBazarDB").collection("offers");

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
        const { sort, startDate, endDate, page = 1, limit = 6 } = req.query;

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

    // GET /ads - Public, approved ads only
    app.get("/ads", async (req, res) => {
      try {
        const result = await adsCollection
          .find({ status: "approved" })
          .sort({ createdAt: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        res.status(500).send({ error: "Failed to fetch ads" });
      }
    });

    //  GET overall stats for a section
    app.get("/stats", async (req, res) => {
      try {
        const [totalUsers, totalVendors, totalProducts, totalAds, totalOrders] =
          await Promise.all([
            usersCollection.countDocuments({ role: "user" }),
            usersCollection.countDocuments({ role: "vendor" }),
            productsCollection.estimatedDocumentCount(),
            adsCollection.estimatedDocumentCount(),
            ordersCollection.estimatedDocumentCount(),
          ]);

        res.send({
          totalUsers,
          totalVendors,
          totalProducts,
          totalAds,
          totalOrders,
        });
      } catch (err) {
        console.error("Stats error:", err);
        res.status(500).send({ message: "Failed to fetch stats" });
      }
    });

    // POST: Add to watchlist
    app.post("/watchlist", verifyToken, async (req, res) => {
      const item = req.body;

      // Convert productId to ObjectId for consistency
      try {
        item.productId = new ObjectId(item.productId);
      } catch {
        return res.status(400).send({ error: "Invalid product ID" });
      }

      const exists = await watchlistCollection.findOne({
        productId: item.productId,
        userEmail: item.userEmail,
      });

      if (exists)
        return res.status(409).send({ error: "Already in watchlist" });

      const result = await watchlistCollection.insertOne(item);
      res.status(201).send(result);
    });

    // GET: Watchlist items with product info
    app.get("/watchlist", verifyToken, async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send({ error: "Email required" });

      const items = await watchlistCollection
        .aggregate([
          { $match: { userEmail: email } },
          {
            $lookup: {
              from: "products",
              localField: "productId",
              foreignField: "_id",
              as: "productInfo",
            },
          },
          { $unwind: "$productInfo" },
          {
            $project: {
              _id: 1,
              productId: 1,
              itemName: "$productInfo.itemName",
              vendorName: "$productInfo.vendorName",
              marketName: "$productInfo.marketName",
              date: "$productInfo.date",
            },
          },
        ])
        .toArray();

      res.send(items);
    });

    // DELETE: Remove from watchlist
    app.delete("/watchlist/:id", verifyToken, async (req, res) => {
      const id = req.params.id;
      const result = await watchlistCollection.deleteOne({
        _id: new ObjectId(id),
      });
      res.send(result);
    });

    // Offer api added by admin for public route
    app.get("/offers", async (req, res) => {
      try {
        const offers = await offersCollection
          .find({})
          .sort({ createdAt: -1 })
          .toArray();
        res.send(offers);
      } catch (err) {
        res.status(500).send({ error: "Failed to fetch offers" });
      }
    });

    // GET: Price history for product
    app.get("/products/:id/history", async (req, res) => {
      const { id } = req.params;
      const product = await productsCollection.findOne({
        _id: new ObjectId(id),
      });
      if (!product) return res.status(404).send({ error: "Not found" });

      const history = product.prices.map((entry) => ({
        date: entry.date,
        price: entry.price,
      }));

      res.send(history);
    });

    // POST: Create Stripe payment session
    const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
    // Create payment session
    app.post("/create-payment", verifyToken, async (req, res) => {
      const { productId, email, price } = req.body;

      try {
        const session = await stripe.checkout.sessions.create({
          payment_method_types: ["card"],
          line_items: [
            {
              price_data: {
                currency: "usd",
                product_data: {
                  name: `Product ID: ${productId}`,
                },
                unit_amount: price * 100,
              },
              quantity: 1,
            },
          ],
          mode: "payment",
          metadata: {
            productId,
            email,
          },
          success_url: `${process.env.CLIENT_URL}/payment-success?productId=${productId}&email=${email}&sessionId={CHECKOUT_SESSION_ID}`,
          cancel_url: `${process.env.CLIENT_URL}/payment-cancel`,
        });

        res.send({ url: session.url });
      } catch (err) {
        console.error("Stripe error:", err);
        res.status(500).send({ error: "Stripe session creation failed" });
      }
    });

    // Save order
    app.post("/save-order", verifyToken, async (req, res) => {
      const { productId, userEmail, sessionId } = req.body;

      if (!sessionId)
        return res.status(400).send({ error: "Missing session ID" });

      const existing = await ordersCollection.findOne({ sessionId });
      if (existing) {
        return res
          .status(200)
          .send({ message: "Order already exists", insertedId: null });
      }

      const order = {
        productId: new ObjectId(productId),
        userEmail,
        sessionId,
        createdAt: new Date(),
      };

      const result = await ordersCollection.insertOne(order);
      res.send(result);
    });

    // GET /orders?email=
    app.get("/orders", verifyToken, async (req, res) => {
      const email = req.query.email;
      if (req.user.email !== email) {
        return res.status(403).send({ error: "Unauthorized" });
      }

      const orders = await ordersCollection
        .aggregate([
          { $match: { userEmail: email } },
          {
            $lookup: {
              from: "products",
              localField: "productId",
              foreignField: "_id",
              as: "product",
            },
          },
          { $unwind: "$product" },
        ])
        .toArray();

      res.send(orders);
    });

    // POST: Submit review
    app.post("/reviews", verifyToken, async (req, res) => {
      const review = req.body;
      const exists = await reviewsCollection.findOne({
        productId: review.productId,
        userEmail: review.userEmail,
      });

      if (exists) return res.status(409).send({ error: "Already reviewed" });

      const result = await reviewsCollection.insertOne(review);
      res.status(201).send(result);
    });

    // GET: Fetch reviews
    app.get("/reviews/:productId", async (req, res) => {
      const { productId } = req.params;
      const reviews = await reviewsCollection.find({ productId }).toArray();
      res.send(reviews);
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
    app.get("/ads/vendor", verifyToken, async (req, res) => {
      console.log("User email from token:", req.user.email);
      const ads = await adsCollection
        .find({
          email: req.user.email, 
          status: { $in: ["approved", "pending"] },
        })
        .toArray();
      console.log("Ads found:", ads.length);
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

    // GET all users (admin only) with search filter
    app.get("/users", verifyToken, verifyAdmin, async (req, res) => {
      const search = req.query.search || "";

      const query = {
        $or: [
          { name: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
        ],
      };

      try {
        const users = await usersCollection.find(search ? query : {}).toArray();
        res.send(users);
      } catch (error) {
        res.status(500).send({ error: "Failed to fetch users" });
      }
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

    // GET all products (admin only) with pagination
    app.get("/admin/products", verifyToken, verifyAdmin, async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;
      const skip = (page - 1) * limit;

      try {
        const [products, totalCount] = await Promise.all([
          productsCollection.find().skip(skip).limit(limit).toArray(),
          productsCollection.estimatedDocumentCount(),
        ]);
        res.send({ products, totalCount });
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

    // GET all orders (admin only)
    app.get("/admin/orders", verifyToken, verifyAdmin, async (req, res) => {
      try {
        const orders = await ordersCollection
          .aggregate([
            {
              $lookup: {
                from: "products",
                localField: "productId",
                foreignField: "_id",
                as: "productInfo",
              },
            },
            { $unwind: "$productInfo" },
          ])
          .toArray();

        res.send(orders);
      } catch (error) {
        res.status(500).send({ error: "Failed to fetch orders" });
      }
    });

    // Post an offer only by admin
    app.post("/offers", verifyToken, verifyAdmin, async (req, res) => {
      const offer = req.body;
      offer.createdAt = new Date();

      try {
        const result = await offersCollection.insertOne(offer);
        res.status(201).send({ insertedId: result.insertedId });
      } catch (err) {
        res.status(500).send({ error: "Failed to add offer" });
      }
    });

    // Dashboard Home Stat
    app.get("/dashboard-stats", verifyToken, async (req, res) => {
      const role = req.query.role;
      const email = req.user.email;

      try {
        if (role === "vendor") {
          const [products, ads] = await Promise.all([
            productsCollection.countDocuments({ email }),
            adsCollection.countDocuments({ email }),
          ]);
          return res.send({ products, ads });
        }

        if (role === "user") {
          const [orders, watchlist] = await Promise.all([
            ordersCollection.countDocuments({ userEmail: email }),
            watchlistCollection.countDocuments({ userEmail: email }),
          ]);
          return res.send({ orders, watchlist });
        }

        if (role === "admin") {
          const [users, allProducts, allAds] = await Promise.all([
            usersCollection.estimatedDocumentCount(),
            productsCollection.estimatedDocumentCount(),
            adsCollection.estimatedDocumentCount(),
          ]);
          return res.send({ users, allProducts, allAds });
        }

        res.status(400).send({ error: "Invalid role" });
      } catch (err) {
        console.error(err);
        res.status(500).send({ error: "Failed to fetch dashboard stats" });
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
