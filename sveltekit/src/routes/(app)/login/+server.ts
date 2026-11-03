import { json } from '@sveltejs/kit';
// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '#lib/server/db.ts'

import { login } from '#lib/server/pw.ts';



export async function POST({ request, params }) {
  try {
      let { formData, action } = await request.json();
      
      if (action == "login") {

        return login(formData.email, formData.password);
 

    } 
  } catch (error) {
      return json({ success: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
