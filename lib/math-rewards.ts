import { isCurriculumReward } from "./curriculum-rewards";
import { isFactorReward } from "./factor-game";
import { isFractionReward } from "./fraction-game";
import { isEquationReward } from "./equation-rewards";

export const isMathGameReward = (code: string) => isCurriculumReward(code) || isFactorReward(code) || isFractionReward(code) || isEquationReward(code);
export const mathRewardTitle = (code: string) => isCurriculumReward(code) ? "数学专题" : isEquationReward(code) ? "方程与验根" : isFractionReward(code) ? "分式化简" : "因式分解";
