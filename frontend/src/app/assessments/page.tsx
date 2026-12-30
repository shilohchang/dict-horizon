import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export default function AssessmentsPage() {
  return (
    <ModulePlaceholder
      title="可参与研判中心"
      phase="阶段 4"
      description="结合规则引擎与 AI 模型对商机进行可参与度研判与优先级评分。"
      capabilities={[
        "8 维度可配置权重评分（客户匹配、能力匹配、资质、预算线索、时间窗口、竞争、合规、案例）",
        "输出建议参与/谨慎参与/不建议参与结论、评分理由、风险提示与待补充信息",
        "支持人工复核与调整评分，全程记录版本与审计日志",
      ]}
    />
  );
}
