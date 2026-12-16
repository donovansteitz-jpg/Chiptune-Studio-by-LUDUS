import { Router, type IRouter } from "express";
import beatsRouter from "./beats";
import dlcRouter from "./dlc";
import healthRouter from "./health";

const router: IRouter = Router();

router.use(healthRouter);
router.use(dlcRouter);
router.use(beatsRouter);

export default router;
