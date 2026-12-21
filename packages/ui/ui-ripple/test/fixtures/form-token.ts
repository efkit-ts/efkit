import { createForm } from "@efkit/ui/form";
import { SignupSchema } from "./form-schema.js";

export const SignupForm = createForm(SignupSchema, { mode: "onChange" });
