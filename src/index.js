import "dotenv/config";
import path from "node:path";
import fs from "node:fs";
import express from "express";
import cors from "cors";
import multer from "multer";
import mime from "mime-types";

import { connectMongo } from "./db.js";
import Counter from "./models/Counter.js";
import Recipe from "./models/Recipe.js";
import Favorite from "./models/Favorite.js";
import Comment from "./models/Comment.js";

const app = express();
const PORT = process.env.PORT || 8080;
const APP_BASE_URL = (process.env.APP_BASE_URL || "").replace(/\/+$/, "");

/* -------------------------- CORS -------------------------- */
const corsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",").map(s => s.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (corsOrigins.length === 0 || corsOrigins.includes(origin)) return cb(null, true);
    return cb(null, false);
  },
  credentials: true
}));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

/* ------------------------ Static files ------------------------ */
const ROOT = process.cwd();
const UPLOAD_DIR = path.join(ROOT, "src", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "7d", index: false }));

const CLIENT_DIR = path.join(ROOT, "client");
if (fs.existsSync(CLIENT_DIR)) {
  app.use(express.static(CLIENT_DIR));
}

/* ------------------------ Multer (images) ------------------------ */
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = mime.extension(file.mimetype) || "bin";
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /image\/(png|jpe?g|gif|webp|heic|avif)/i.test(file.mimetype);
    cb(ok ? null : new Error("Invalid image type"), ok);
  }
});

/* --------------------- Helpers --------------------- */
async function nextRecipeId() {
  const c = await Counter.findByIdAndUpdate(
    { _id: "recipe_id" },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return c.seq;
}

function linesToArray(v) {
  return String(v || "")
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);
}

function publicImagePath(filename) {
  const rel = `/uploads/${filename}`;
  return APP_BASE_URL ? `${APP_BASE_URL}${rel}` : rel;
}

/* ==================== Legacy Endpoints ==================== */
app.post("/api/addRecipe.php", upload.single("imageUpload"), async (req, res) => {
  try {
    const {
      recipeTitle = "",
      servings = "",
      prepTime = "",
      recipeIngredients = "",
      recipeInstructions = "",
      imageUrl = ""
    } = req.body;

    let imgUrl = imageUrl?.trim() || "";
    if (req.file) imgUrl = publicImagePath(req.file.filename);

    if (!String(recipeTitle).trim()) {
      return res.status(400).type("text/plain").send("Title is required");
    }

    const recipe_id = await nextRecipeId();
    await Recipe.create({
      recipe_id,
      title: String(recipeTitle).trim(),
      servings: String(servings || ""),
      prepTime: String(prepTime || ""),
      ingredients: linesToArray(recipeIngredients),
      instructions: linesToArray(recipeInstructions),
      image_url: imgUrl
    });

    res.type("text/plain").send("Recipe added successfully!");
  } catch (e) {
    console.error("addRecipe.php error:", e);
    res.status(500).type("text/plain").send("Failed to add recipe.");
  }
});

app.get("/api/getRecipes.php", async (_req, res) => {
  try {
    const recipes = await Recipe.find().sort({ created_at: -1, _id: -1 }).lean();
    res.json(recipes);
  } catch (e) {
    console.error(e);
    res.status(500).json([]);
  }
});

// Favorites
app.post("/api/addFav.php", async (req, res) => {
  try {
    const recipe_id = Number(req.body.recipe_id);
    if (!Number.isFinite(recipe_id)) return res.json({ success: false, message: "Invalid recipe_id" });
    await Favorite.updateOne({ recipe_id }, { $setOnInsert: { recipe_id } }, { upsert: true });
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.json({ success: false, message: "Failed to add favorite" });
  }
});

app.post("/api/removeFav.php", async (req, res) => {
  try {
    const recipe_id = Number(req.body.recipe_id);
    if (!Number.isFinite(recipe_id)) return res.json({ success: false, message: "Invalid recipe_id" });
    await Favorite.deleteOne({ recipe_id });
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.json({ success: false, message: "Failed to remove favorite" });
  }
});

app.get("/api/getFavIds.php", async (_req, res) => {
  try {
    const favs = await Favorite.find().lean();
    res.json({ success: true, favorites: favs.map(f => String(f.recipe_id)) });
  } catch (e) {
    console.error(e);
    res.json({ success: false, favorites: [] });
  }
});

app.get("/api/getFav.php", async (_req, res) => {
  try {
    const favs = await Favorite.find().lean();
    const ids = favs.map(f => f.recipe_id);
    const recipes = await Recipe.find({ recipe_id: { $in: ids } }).lean();
    const byId = new Map(recipes.map(r => [r.recipe_id, r]));
    res.json(ids.map(id => byId.get(id)).filter(Boolean));
  } catch (e) {
    console.error(e);
    res.status(500).json([]);
  }
});

// Comments
app.get("/api/getComment.php", async (req, res) => {
  try {
    const recipe_id = Number(req.query.recipe_id);
    if (!Number.isFinite(recipe_id)) return res.json({ success: false, message: "Invalid recipe_id" });
    const comments = await Comment.find({ recipe_id }).sort({ created_at: -1 }).lean();
    const ratings = comments.map(c => Number(c.rating || 0)).filter(n => Number.isFinite(n) && n > 0);
    const rating_count = ratings.length;
    const avg_rating = rating_count ? Math.round((ratings.reduce((a,b)=>a+b,0)/rating_count) * 10)/10 : 0;
    res.json({ success: true, avg_rating, rating_count, comments });
  } catch (e) {
    console.error(e);
    res.json({ success: false, message: "Failed to load comments" });
  }
});

app.post("/api/addComment.php", async (req, res) => {
  try {
    const recipe_id = Number(req.body.recipe_id);
    const comment_text = String(req.body.comment_text || "").trim();
    let rating = Number(req.body.rating || 0);
    if (!Number.isFinite(recipe_id) || !comment_text) {
      return res.json({ success: false, message: "recipe_id and comment_text are required" });
    }
    if (!Number.isFinite(rating)) rating = 0;
    rating = Math.min(5, Math.max(0, Math.floor(rating)));
    const exists = await Recipe.exists({ recipe_id });
    if (!exists) return res.json({ success: false, message: "Recipe not found" });
    await Comment.create({ recipe_id, comment_text, rating });
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.json({ success: false, message: "Failed to add comment" });
  }
});

/* ======================= REST Endpoints ======================= */
app.post("/api/recipes", upload.single("image"), async (req, res) => {
  try {
    const b = req.body;
    const title        = (b.title ?? b.recipeTitle ?? "").trim();
    const prepTime     = b.prepTime ?? b.prep_time ?? "";
    const servings     = b.servings ?? "";
    const ingredients  = linesToArray(b.ingredients ?? b.recipeIngredients);
    const instructions = linesToArray(b.instructions ?? b.recipeInstructions);
    const image_url_in = b.image_url ?? b.imageUrl ?? "";

    if (!title) return res.status(400).json({ success:false, message:"Title is required" });

    let image_url = image_url_in;
    if (req.file) image_url = publicImagePath(req.file.filename);

    const recipe_id = await nextRecipeId();
    const doc = await Recipe.create({ recipe_id, title, prepTime, servings, ingredients, instructions, image_url });
    res.json({ success: true, recipe: doc });
  } catch (e) {
    console.error("POST /api/recipes error:", e);
    res.status(500).json({ success:false, message:"Failed to add recipe" });
  }
});

app.get("/api/recipes", async (_req, res) => {
  try {
    const recipes = await Recipe.find().sort({ created_at: -1, _id: -1 }).lean();
    res.json(recipes);
  } catch (e) {
    console.error(e);
    res.status(500).json([]);
  }
});

app.put("/api/recipes/:id", upload.single("image"), async (req, res) => {
  try {
    const recipe_id = Number((req.params.id || "").trim());
    if (!Number.isFinite(recipe_id)) {
      return res.status(400).json({ success: false, message: "Invalid recipe_id" });
    }

    const b = req.body || {};
    const update = {};

    if (typeof b.title === "string" && b.title.trim()) update.title = b.title.trim();
    if (typeof b.prepTime === "string") update.prepTime = b.prepTime;
    if (typeof b.servings === "string" || typeof b.servings === "number") update.servings = b.servings;
    if (typeof b.ingredients === "string" && b.ingredients.trim()) {
      update.ingredients = linesToArray(b.ingredients);
    }
    if (typeof b.instructions === "string" && b.instructions.trim()) {
      update.instructions = linesToArray(b.instructions);
    }

    if (req.file) {
      update.image_url = publicImagePath(req.file.filename);
    } else if (typeof b.imageUrl === "string" && b.imageUrl.trim()) {
      update.image_url = b.imageUrl.trim();
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({ success: false, message: "No fields to update" });
    }

    const doc = await Recipe.findOneAndUpdate(
      { recipe_id },
      { $set: update },
      { new: true, runValidators: false }
    );

    if (!doc) return res.json({ success: false, message: "Recipe not found" });
    return res.json({ success: true, recipe: doc });
  } catch (e) {
    console.error("UPDATE /api/recipes/:id error:", e);
    return res.status(500).json({ success: false, message: "Failed to update recipe" });
  }
});

app.delete("/api/recipes/:id", async (req, res) => {
  try {
    const recipe_id = Number(req.params.id);
    if (!Number.isFinite(recipe_id)) {
      return res.status(400).json({ success: false, message: "Invalid recipe_id" });
    }

    const result = await Recipe.deleteOne({ recipe_id });
    if (result.deletedCount === 0) {
      return res.json({ success: false, message: "Recipe not found" });
    }

    await Favorite.deleteMany({ recipe_id });
    await Comment.deleteMany({ recipe_id });

    res.json({ success: true, message: "Recipe deleted" });
  } catch (e) {
    console.error("Delete recipe error:", e);
    res.status(500).json({ success: false, message: "Failed to delete recipe" });
  }
});

/* ----------------------------- Health ----------------------------- */
app.get("/api/health", (_req, res) => res.json({ ok: true }));

/* ----------------------------- Boot ------------------------------- */
(async () => {
  try {
    await connectMongo(process.env.MONGODB_URI);
    app.listen(PORT, () => console.log(`API on http://localhost:${PORT}`));
  } catch (e) {
    console.error("Failed to start:", e);
    process.exit(1);
  }
})();
