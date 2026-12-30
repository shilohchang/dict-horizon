import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export default function ProposalsPage() {
  return (
    <ModulePlaceholder
      title="方案中心"
      phase="阶段 5"
      description="基于商机、能力库、案例库与方案模板辅助生成章节化方案草稿。"
      capabilities={[
        "章节化编辑、插入能力条目与历史案例、自动标注引用来源",
        "强制标注“AI 辅助生成草稿，需人工审核”水印与状态流转",
        "支持方案版本管理与 Word / PDF 导出",
      ]}
    />
  );
}
