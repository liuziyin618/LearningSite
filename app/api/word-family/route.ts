import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { wordFamilyCard } from "@/lib/word-families";
import { UserError } from "@/lib/errors";
export async function GET(request: NextRequest) {
  const actor=await currentUser();
  if(!actor)return NextResponse.json({error:"请先登录"},{status:401});
  try {
    const result=await db.$transaction(async tx=>{
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      return wordFamilyCard(tx,actor,request.nextUrl.searchParams.get("term")??"",request.nextUrl.searchParams.get("context")==="prepare"?"prepare":"study");
    },{isolationLevel:"RepeatableRead",timeout:20000});
    return NextResponse.json(result,{headers:{"Cache-Control":"private, no-store"}});
  } catch(e) {
    if(e instanceof UserError)return NextResponse.json({error:e.message},{status:e.status});
    console.error("word-family lookup failed");
    return NextResponse.json({error:"词族卡片暂时无法加载，请重试"},{status:500});
  }
}
