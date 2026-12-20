import { formatDuration } from "../lib/time";

export function MathImprovementBonus({ stage, improvement, originalSeconds, totalSeconds }: {
  stage: number; improvement: { improvementMs: number | null; bonusUnits: number; bonusRateSeconds: number; bonusSeconds: number };
  originalSeconds: number; totalSeconds: number;
}) {
  return <p className="factor-reward-breakdown math-improvement-bonus">原奖励 {formatDuration(originalSeconds)} + 提速加奖 {formatDuration(improvement.bonusSeconds)} = {formatDuration(totalSeconds)}。
    提速 {Math.max(0, improvement.improvementMs ?? 0) / 1000} 秒 × {stage}关 ÷ 10，向下取整为 {improvement.bonusUnits} 份，每份 {formatDuration(improvement.bonusRateSeconds)}。</p>;
}
