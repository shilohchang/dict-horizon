"use client";

import Link from "next/link";
import { ArrowRight, Puzzle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function PluginManagerPanel() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Puzzle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          插件管理已升级为独立工作台
        </CardTitle>
        <CardDescription className="text-xs">
          支持以卡片视图查看插件 Logo、名称、描述、调度设置、对外快捷操作及参数配置。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button size="sm" render={<Link href="/plugins" />}>
          前往插件管理页面
          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
        </Button>
      </CardContent>
    </Card>
  );
}
