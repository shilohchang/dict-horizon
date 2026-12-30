import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export default function KnowledgePage() {
  return (
    <ModulePlaceholder
      title="知识库与模板库"
      phase="阶段 5"
      description="沉淀运营商能力库、历史案例库、方案/报批模板、评分规则与敏感词库。"
      capabilities={[
        "能力库、案例库、方案模板、报批模板与敏感词库分权限维护",
        "支持版本号管理、检索引用与来源追溯",
        "为研判中心、方案中心与报批中心提供可追溯知识依据",
      ]}
    />
  );
}
