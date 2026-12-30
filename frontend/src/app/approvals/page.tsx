import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export default function ApprovalsPage() {
  return (
    <ModulePlaceholder
      title="报批中心"
      phase="阶段 5"
      description="辅助生成商机报备、立项请示、审批单等结构化报批材料草稿。"
      capabilities={[
        "自动引用商机研判结论、方案摘要、风险提示与原始来源依据",
        "模板化结构输出并支持 Word / PDF 导出，严禁生成正式公文编号",
        "支持人工审核流转与导出审计留痕",
      ]}
    />
  );
}
