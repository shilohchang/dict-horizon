import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface ModulePlaceholderProps {
  title: string;
  phase: string;
  description: string;
  capabilities: string[];
}

export function ModulePlaceholder({
  title,
  phase,
  description,
  capabilities,
}: ModulePlaceholderProps) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              {title}
            </h2>
            <Badge variant="secondary">{phase}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <Button variant="outline" render={<Link href="/" />}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          返回工作台
        </Button>
      </div>

      <Alert>
        <Info className="h-4 w-4" />
        <AlertTitle>模块建设中</AlertTitle>
        <AlertDescription>
          该模块计划在「{phase}」上线。
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">本模块计划交付能力</CardTitle>
          <CardDescription>严格遵循全流程留痕、来源追溯与人工复核要求</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
            {capabilities.map((cap) => (
              <li key={cap}>{cap}</li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
