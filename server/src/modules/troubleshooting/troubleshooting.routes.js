import express from "express";
import { getTroubleshooting } from "./troubleshooting.service.js";

const router = express.Router();

router.post("/", (req, res) => {
  const result = getTroubleshooting(req.body);

  if (!result.success) {
    return res.status(result.status).json({
      message: result.message,
    });
  }

  return res.status(200).json({
    suggestions: result.suggestions,
    message: result.message,
  });
});

export default router;