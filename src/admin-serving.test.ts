import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApiApp } from "./app.js";
import { createTestPool } from "./test-db.js";

const db=createTestPool();
let adminDistPath="";
const appOrigin={db,adminEmail:"admin@example.test",adminPassword:"correct-password",sessionSecret:"local-test-session-secret-more-than-32",adminDistPath:""};
let app:ReturnType<typeof createApiApp>;

beforeAll(async()=>{
  adminDistPath=await mkdtemp(join(tmpdir(),"anika-admin-dist-"));
  await mkdir(join(adminDistPath,"assets"));
  await writeFile(join(adminDistPath,"index.html"),"<!doctype html><title>Admin fixture</title>");
  await writeFile(join(adminDistPath,"anika-logo.svg"),"<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
  await writeFile(join(adminDistPath,"assets","app.js"),"window.adminReady = true;");
  app=createApiApp({...appOrigin,adminDistPath});
});
afterAll(async()=>{await rm(adminDistPath,{recursive:true,force:true});await db.end();});

describe("combined Admin and API service",()=>{
  it("provides a public availability check without requiring sign-in",async()=>{
    await request(app).get("/health").expect(200).expect({status:"ok"});
  });

  it("serves the Admin app at /admin and supports refreshed Admin routes",async()=>{
    await request(app).get("/admin").expect(200).expect(/Admin fixture/);
    await request(app).get("/admin/fleet/enquiries").expect(200).expect(/Admin fixture/);
  });

  it("serves Admin build assets from the same origin",async()=>{
    const asset=await request(app).get("/admin/assets/app.js").expect(200).expect("Content-Type",/javascript/);
    expect(asset.text).toContain("adminReady");
  });

  it("serves the Admin logo from the combined service",async()=>{
    const logo=await request(app).get("/admin/anika-logo.svg").expect(200).expect("Content-Type",/svg/);
    expect(logo.body.toString("utf8")).toContain("<svg");
  });
});
