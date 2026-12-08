import { json } from '@sveltejs/kit';
// import { PrismaClient } from '@prisma/client';
// const prisma = new PrismaClient();
import { prisma } from '$lib/server/db'

import { login } from '$lib/server/pw.js';



export async function POST({ request, params }) {
  try {
      let { formData, action } = await request.json();
      
      if (action == "login") {

        return login(formData.email, formData.password);
 

    } 
  } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected login error';
      return json({ success: false, error: message }, { status: 500 });
  }
}
