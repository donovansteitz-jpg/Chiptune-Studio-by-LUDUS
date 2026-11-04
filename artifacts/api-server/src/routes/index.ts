import { Router, type IRouter } from "express";
import dlcRouter from "./dlc";
import healthRouter from "./health";

const router: IRouter = Router();

router.use(healthRouter);
router.use(dlcRouter);

export default router;
