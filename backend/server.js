// server.js
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
const mongoose = require("mongoose");
const multer = require("multer");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const cookieParser = require("cookie-parser");
const nodemailer = require("nodemailer");
const PDFDocument = require("pdfkit");
const { Readable } = require("stream");
const { v2: cloudinary } = require("cloudinary");
require("dotenv").config();

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());

// Serve frontend
app.use(express.static(path.join(__dirname, "frontend")));

// ---- MongoDB ----
mongoose
  .connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => console.error("❌ MongoDB error:", err));

// ---- Cloudinary ----
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// ---- Multer (memory) ----
const upload = multer({ storage: multer.memoryStorage() });

// ---- Models ----
const userSchema = new mongoose.Schema(
  {
    email: { type: String, unique: true },
    password: String,
    role: { type: String, enum: ["admin", "user"], default: "user" }
  },
  { timestamps: true }
);
const User = mongoose.model("User", userSchema);

const applicationSchema = new mongoose.Schema(
  {
    // Personal
    firstName: String,
    lastName: String,
    email: String,
    phone: String,
    dob: String,
    gender: String,
    address: String,
    city: String,
    country: String,
    postalCode: String,
    // Academic
    highSchool: String,
    highSchoolGPA: String,
    graduationYear: String,
    previousDegree: String,
    desiredCourse: String,
    // SOP + files
    statement: String,
    photo: String,          // Cloudinary URL
    documents: [String],    // Cloudinary URLs
    status: { type: String, enum: ["submitted", "reviewing", "accepted", "rejected"], default: "submitted" }
  },
  { timestamps: true }
);
const Application = mongoose.model("Application", applicationSchema);

// ---- Seed Admin ----
(async () => {
  const email = process.env.ADMIN_EMAIL;
  const pass = process.env.ADMIN_PASSWORD;
  if (email && pass) {
    const exists = await User.findOne({ email });
    if (!exists) {
      const hash = await bcrypt.hash(pass, 10);
      await User.create({ email, password: hash, role: "admin" });
      console.log("👑 Admin user seeded:", email);
    }
  }
})();

// ---- Auth helpers ----
function signToken(user) {
  return jwt.sign({ uid: user._id, role: user.role, email: user.email }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES || "7d"
  });
}
function auth(req, res, next) {
  const hdr = req.headers.authorization || "";
  const token = hdr.startsWith("Bearer ") ? hdr.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Unauthorized" });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ message: "Invalid token" });
  }
}
function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ message: "Admin only" });
  next();
}

// ---- Auth Routes ----
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email });
  if (!user) return res.status(401).json({ message: "Invalid credentials" });
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(401).json({ message: "Invalid credentials" });
  const token = signToken(user);
  res.json({ token, role: user.role, email: user.email });
});
app.get("/api/auth/me", auth, (req, res) => {
  res.json({ email: req.user.email, role: req.user.role });
});

// ---- Cloudinary upload helper ----
async function uploadBufferToCloudinary(buffer, folder, filename) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, public_id: filename ? filename.replace(/\.[^/.]+$/, "") : undefined, resource_type: "auto" },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    Readable.from(buffer).pipe(stream);
  });
}

// ---- Upload endpoint (photo + docs) ----
app.post(
  "/api/upload",
  auth, // admin & user both can upload (form may require auth if you want; for now admin only on dashboard, public create uses public upload below)
  upload.fields([{ name: "photo", maxCount: 1 }, { name: "documents", maxCount: 5 }]),
  async (req, res) => {
    try {
      const out = { photo: null, documents: [] };
      if (req.files?.photo?.[0]) {
        const r = await uploadBufferToCloudinary(req.files.photo[0].buffer, "admissions/photos", req.files.photo[0].originalname);
        out.photo = r.secure_url;
      }
      if (req.files?.documents?.length) {
        for (const f of req.files.documents) {
          const r = await uploadBufferToCloudinary(f.buffer, "admissions/docs", f.originalname);
          out.documents.push(r.secure_url);
        }
      }
      res.json(out);
    } catch (e) {
      console.error(e);
      res.status(500).json({ message: "Upload failed" });
    }
  }
);

// ---- Public Upload (no auth) for applicant form ----
app.post(
  "/api/public-upload",
  upload.fields([{ name: "photo", maxCount: 1 }, { name: "documents", maxCount: 5 }]),
  async (req, res) => {
    try {
      const out = { photo: null, documents: [] };
      if (req.files?.photo?.[0]) {
        const r = await uploadBufferToCloudinary(req.files.photo[0].buffer, "admissions/photos", req.files.photo[0].originalname);
        out.photo = r.secure_url;
      }
      if (req.files?.documents?.length) {
        for (const f of req.files.documents) {
          const r = await uploadBufferToCloudinary(f.buffer, "admissions/docs", f.originalname);
          out.documents.push(r.secure_url);
        }
      }
      res.json(out);
    } catch (e) {
      console.error(e);
      res.status(500).json({ message: "Upload failed" });
    }
  }
);

// ---- Applications CRUD ----

// Create (public)
app.post("/api/applications", async (req, res) => {
  try {
    const required = ["firstName", "lastName", "email", "dob", "desiredCourse", "statement"];
    for (const k of required) if (!req.body[k] || String(req.body[k]).trim() === "") return res.status(400).json({ message: `${k} is required` });
    const created = await Application.create(req.body);
    res.status(201).json(created);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Server error" });
  }
});

// List all (admin)
app.get("/api/applications", auth, requireAdmin, async (req, res) => {
  const q = (req.query.q || "").toLowerCase().trim();
  const items = await Application.find().sort({ createdAt: -1 }).lean();
  if (!q) return res.json(items);
  const filtered = items.filter((it) =>
    [it.firstName, it.lastName, it.email, it.desiredCourse, it.statement, it.city, it.country]
      .some((f) => (f || "").toString().toLowerCase().includes(q))
  );
  res.json(filtered);
});

// Read one (admin)
app.get("/api/applications/:id", auth, requireAdmin, async (req, res) => {
  const it = await Application.findById(req.params.id).lean();
  if (!it) return res.status(404).json({ message: "Not found" });
  res.json(it);
});

// Update (admin)
app.put("/api/applications/:id", auth, requireAdmin, async (req, res) => {
  const updated = await Application.findByIdAndUpdate(req.params.id, req.body, { new: true });
  if (!updated) return res.status(404).json({ message: "Not found" });
  res.json(updated);
});

// Delete (admin)
app.delete("/api/applications/:id", auth, requireAdmin, async (req, res) => {
  const del = await Application.findByIdAndDelete(req.params.id);
  if (!del) return res.status(404).json({ message: "Not found" });
  res.json({ message: "Deleted" });
});

// ---- PDF (admin) ----
app.get("/api/applications/:id/pdf", auth, requireAdmin, async (req, res) => {
  const appData = await Application.findById(req.params.id).lean();
  if (!appData) return res.status(404).json({ message: "Not found" });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="application_${appData.firstName}_${appData.lastName}.pdf"`);

  const doc = new PDFDocument({ margin: 40 });
  doc.pipe(res);

  doc.fontSize(18).text("Application Summary", { underline: true });
  doc.moveDown();

  const L = (k, v) => doc.font("Helvetica-Bold").text(`${k}: `, { continued: true }).font("Helvetica").text(v || "—");

  L("Name", `${appData.firstName} ${appData.lastName}`);
  L("Email", appData.email);
  L("Phone", appData.phone);
  L("DOB", appData.dob);
  L("Gender", appData.gender);
  L("Address", `${appData.address || ""} ${appData.city || ""} ${appData.country || ""} ${appData.postalCode || ""}`);
  L("Desired Course", appData.desiredCourse);
  L("High School", appData.highSchool);
  L("GPA", appData.highSchoolGPA);
  L("Graduation Year", appData.graduationYear);
  L("Previous Degree", appData.previousDegree);
  L("Status", appData.status);
  doc.moveDown();
  doc.font("Helvetica-Bold").text("Statement of Purpose:");
  doc.font("Helvetica").text(appData.statement || "", { width: 520 });
  doc.moveDown();

  if (appData.photo) {
    doc.font("Helvetica-Bold").text("Photo URL:");
    doc.font("Helvetica").fillColor("blue").text(appData.photo, { link: appData.photo, underline: true });
    doc.fillColor("black");
  }
  if (appData.documents?.length) {
    doc.moveDown();
    doc.font("Helvetica-Bold").text("Documents:");
    doc.font("Helvetica");
    appData.documents.forEach((u, i) => doc.fillColor("blue").text(`${i + 1}. ${u}`, { link: u, underline: true }).fillColor("black"));
  }

  doc.end();
});

// ---- Email applicant with PDF (admin) ----
app.post("/api/applications/:id/email", auth, requireAdmin, async (req, res) => {
  try {
    const appData = await Application.findById(req.params.id).lean();
    if (!appData) return res.status(404).json({ message: "Not found" });

    // generate PDF to buffer
    const pdfBuffer = await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40 });
      const chunks = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));

      doc.fontSize(18).text("Application Summary", { underline: true });
      doc.moveDown();

      const L = (k, v) => doc.font("Helvetica-Bold").text(`${k}: `, { continued: true }).font("Helvetica").text(v || "—");
      L("Name", `${appData.firstName} ${appData.lastName}`);
      L("Email", appData.email);
      L("Phone", appData.phone);
      L("Course", appData.desiredCourse);
      doc.moveDown();
      doc.font("Helvetica-Bold").text("Statement:");
      doc.font("Helvetica").text(appData.statement || "", { width: 520 });
      doc.end();
    });

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: false,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });

    await transporter.sendMail({
      from: process.env.FROM_EMAIL || process.env.SMTP_USER,
      to: appData.email,
      subject: `Your Application — ${appData.firstName} ${appData.lastName}`,
      text: `Dear ${appData.firstName},\n\nPlease find attached the PDF summary of your application.\n\nRegards,\nAdmissions Team`,
      attachments: [{ filename: `application_${appData.firstName}_${appData.lastName}.pdf`, content: pdfBuffer }]
    });

    res.json({ message: "Email sent" });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Email failed" });
  }
});

// ---- Root -> SPA ----
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "frontend", "index.html"));
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running at http://localhost:${PORT}`));
