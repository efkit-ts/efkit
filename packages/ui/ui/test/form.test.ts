import type { StandardSchema } from "effect";
import type { Validation } from "effect/ui";
import { Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import type { Form, FormContext, FormSchema, UseFormOptions } from "../src/index.js";
import { createForm, FormInvalid, FormNotReady } from "../src/index.js";

const SignupSchema = Schema.Struct({
  email: Schema.NonEmptyString.pipe(Schema.annotateKey({ messageMissingKey: "Email is required" })),
  description: Schema.String,
  role: Schema.Literals(["member", "admin"]).pipe(
    Schema.annotateKey({ messageMissingKey: "Pick a role" }),
  ),
  active: Schema.Boolean,
});

const SignupValues = { email: "", description: "", role: "member", active: false } as const;

const SignupForm = createForm(SignupSchema, { mode: "onBlur" });

function formOf(): Form<typeof SignupSchema> {
  return SignupForm.create({ initialValues: { ...SignupValues } });
}

function activeOf<S extends FormSchema>(token: FormContext<S>): Form<S> | undefined {
  return (token as unknown as { get(): Form<S> | undefined }).get();
}

function fieldState<S extends FormSchema>(form: Form<S>, path: string): Validation.Field<unknown> {
  return (form.field(path as never) as unknown as { get(): Validation.Field<unknown> }).get();
}

async function invalidOf(effect: Effect.Effect<unknown, unknown>): Promise<FormInvalid> {
  const exit = await Effect.runPromiseExit(effect);
  if (Exit.isSuccess(exit)) {
    throw new Error("Expected the form parse to fail");
  }
  const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail");
  if (!failure || failure._tag !== "Fail") {
    throw new Error("Expected a typed failure");
  }
  return failure.error as FormInvalid;
}

describe("createForm", () => {
  it("returns a token whose internal store holds one active instance", () => {
    const token = createForm(SignupSchema);
    expect(activeOf(token)).toBeUndefined();
    const first = token.create({ initialValues: { ...SignupValues } });
    expect(activeOf(token)).toBe(first);
    const second = token.create({
      initialValues: { email: "ada@example.com", description: "", role: "admin", active: true },
    });
    expect(activeOf(token)).toBe(second);
    expect(second).not.toBe(first);
    expect(first.values().email).toBe("");
    expect(second.values().email).toBe("ada@example.com");
  });

  it("rejects a schema that is neither an Effect Schema nor a Standard Schema", () => {
    expect(() => createForm({} as never)).toThrow(/Standard Schema/);
  });

  it("requires initial values on the instance, not the token", () => {
    const token = createForm(SignupSchema);
    expect(() => token.create({} as UseFormOptions<typeof SignupSchema>)).toThrow(/initial values/);
    const form = token.create({ initialValues: { ...SignupValues, email: "ada@example.com" } });
    expect(form.values()).toMatchObject({ email: "ada@example.com" });
    expect("initialValues" in token).toBe(false);
  });

  it("token.submitted parses the active instance or fails with FormNotReady", async () => {
    const token = createForm(SignupSchema);
    await expect(Effect.runPromise(token.submitted)).rejects.toMatchObject({
      _tag: "FormNotReady",
    });
    await expect(token.submitted.promise()).rejects.toBeInstanceOf(FormNotReady);

    const form = token.create({
      initialValues: { email: "ada@example.com", description: "", role: "member", active: false },
    });
    await expect(token.submitted.promise()).resolves.toEqual({
      email: "ada@example.com",
      description: "",
      role: "member",
      active: false,
    });
    form.setValue("/email", "");
    await expect(token.submitted.promise()).rejects.toMatchObject({ _tag: "FormInvalid" });
  });

  it("derives field state with mode onBlur and validates before parsing", async () => {
    const form = formOf();
    expect(fieldState(form, "/email")._tag).toBe("NotValidated");
    expect(form.field("/email").validate()).toBe(false);
    expect(form.field("/email").errors()).toEqual(["Email is required"]);
    expect(form.field("/email").validate()).toBe(false);

    form.field("/email").setValue("ada@example.com");
    expect(form.field("/email").errors()).toEqual([]);
    expect(fieldState(form, "/email")._tag).toBe("Valid");
    expect(fieldState(form, "/active")._tag).toBe("NotValidated");
    await expect(form.parse().promise()).resolves.toEqual({
      email: "ada@example.com",
      description: "",
      role: "member",
      active: false,
    });
  });

  it("hides errors until submit in onSubmit mode and reports all field errors", async () => {
    const token = createForm(SignupSchema);
    const form = token.create({ initialValues: { ...SignupValues } });
    expect(fieldState(form, "/email")._tag).toBe("NotValidated");
    expect(form.errors()).toEqual([]);
    expect(form.submitted()).toBe(false);

    const failure = await invalidOf(form.parse());
    expect(form.submitted()).toBe(true);
    expect(failure._tag).toBe("FormInvalid");
    expect(failure.errors).toEqual([{ path: "/email", errors: ["Email is required"] }]);
    expect(form.field("/email").errors()).toEqual(["Email is required"]);
    expect(form.errors()).toEqual([{ path: "/email", errors: ["Email is required"] }]);
  });

  it("validates field schema rules and required messages", async () => {
    const token = createForm(
      Schema.Struct({
        age: Schema.FiniteFromString,
        role: Schema.Literals(["member", "admin"]).pipe(
          Schema.annotateKey({ messageMissingKey: "Pick a role" }),
        ),
      }),
      { mode: "onBlur" },
    );
    const form = token.create({ initialValues: { age: "", role: "member" } });
    form.field("/age").setValue("not-a-number");
    expect(form.field("/age").validate()).toBe(false);
    expect(form.field("/age").errors()).toEqual(["Expected a finite number"]);

    const role = form.field("/role");
    role.setValue("" as never);
    expect(role.validate()).toBe(false);
    expect(role.errors()).toEqual(["Pick a role"]);
    role.setValue("other" as never);
    expect(role.errors()).toEqual(['Expected "member" | "admin"']);
  });

  it("reports every failing rule when errors is all", () => {
    const schema = Schema.Struct({
      code: Schema.String.pipe(
        Schema.check(Schema.isMinLength(3, { message: "Too short" })),
        Schema.check(Schema.isPattern(/^[a-z]+$/, { message: "Lowercase only" })),
      ),
    });
    const form = createForm(schema, { mode: "onChange", errors: "all" }).create({
      initialValues: { code: "abc" },
    });
    form.field("/code").setValue("A");
    expect(form.field("/code").errors()).toEqual(["Too short", "Lowercase only"]);
  });

  it("supports nested pointers and escaped JSON Pointer tokens", async () => {
    const schema = Schema.Struct({
      profile: Schema.Struct({
        city: Schema.NonEmptyString.pipe(
          Schema.annotateKey({ messageMissingKey: "City is required" }),
        ),
      }),
      "a/b~c": Schema.NonEmptyString,
    });
    const form = createForm(schema).create({
      initialValues: { profile: { city: "" }, "a/b~c": "x" },
    });
    form.setValue("/profile/city", "Paris");
    expect(form.values()).toEqual({ profile: { city: "Paris" }, "a/b~c": "x" });
    form.setValue("/a~1b~0c", "y");
    expect(form.values()["a/b~c"]).toBe("y");
    expect(form.field("/a~1b~0c").name).toBe("/a~1b~0c");
    await expect(form.parse().promise()).resolves.toEqual({
      profile: { city: "Paris" },
      "a/b~c": "y",
    });
    form.setValue("/profile/city", "");
    const failure = await invalidOf(form.parse());
    expect(failure.errors).toEqual([{ path: "/profile/city", errors: ["City is required"] }]);
  });

  it("updates values and metadata, rejects errors and resets", async () => {
    const form = formOf();
    const field = form.field("/description");
    let notifications = 0;
    (
      field as unknown as {
        subscribe(reader: (value: unknown) => void): () => void;
      }
    ).subscribe(() => {
      notifications += 1;
    });
    field.setValue("Hello");
    expect(form.values()).toMatchObject({ description: "Hello" });
    expect(form.edited()).toBe(true);
    expect(field.edited()).toBe(true);
    expect(field.dirty()).toBe(true);
    expect(notifications).toBe(1);

    form.setValue("/email", "ada@example.com");
    expect(notifications).toBe(1);

    form.rejectField("/description", "Too long");
    expect(field.errors()).toEqual(["Too long"]);
    expect(form.errors()).toContainEqual({ path: "/description", errors: ["Too long"] });
    field.setValue("Hi");
    expect(field.errors()).toEqual([]);
    expect(field.validate()).toBe(true);

    form.reject({ email: ["Taken"], description: [] });
    expect(form.errors()).toContainEqual({ path: "/email", errors: ["Taken"] });
    expect(form.field("/email").errors()).toEqual(["Taken"]);
    form.reject({ email: "Still taken" });
    expect(form.field("/email").errors()).toEqual(["Still taken"]);
    form.rejectField("/email", []);
    expect(form.field("/email").errors()).toEqual([]);

    form.reset();
    expect(form.values()).toEqual(SignupValues);
    expect(form.edited()).toBe(false);
    expect(form.dirty()).toBe(false);
    expect(form.submitted()).toBe(false);
    expect(form.errors()).toEqual([]);
    expect((form as unknown as { get(): Record<string, unknown> }).get()).not.toHaveProperty(
      "touched",
    );
    expect((form as unknown as { get(): Record<string, unknown> }).get()).not.toHaveProperty(
      "tried",
    );

    form.setValues({ email: "grace@example.com", description: "", role: "admin", active: true });
    expect(form.values()).toMatchObject({ email: "grace@example.com", role: "admin" });
    expect(form.edited()).toBe(false);
    expect(form.dirty()).toBe(true);
  });

  it("accepts nested setValues patches and merges objects while replacing leaves and arrays", () => {
    const schema = Schema.Struct({
      email: Schema.String,
      profile: Schema.Struct({ city: Schema.String, zip: Schema.String }),
      addresses: Schema.Array(Schema.Struct({ street: Schema.String })),
    });
    const form = createForm(schema).create({
      initialValues: {
        email: "a@example.com",
        profile: { city: "Paris", zip: "75001" },
        addresses: [{ street: "One" }, { street: "Two" }],
      },
    });
    form.setValues({ profile: { city: "Lyon" } });
    expect(form.values().profile).toEqual({ city: "Lyon", zip: "75001" });
    form.setValues({ addresses: [{ street: "Main" }] });
    expect(form.values().addresses).toEqual([{ street: "Main" }]);
    form.setValues({ email: "b@example.com" });
    expect(form.values()).toEqual({
      email: "b@example.com",
      profile: { city: "Lyon", zip: "75001" },
      addresses: [{ street: "Main" }],
    });
  });

  it("supports field prop getters for every control family", () => {
    const form = createForm(
      Schema.Struct({
        text: Schema.String,
        checked: Schema.Boolean,
        radio: Schema.String,
        file: Schema.Any,
        hidden: Schema.String,
        notes: Schema.String,
        choice: Schema.String,
        choices: Schema.Array(Schema.String),
      }),
    ).create({
      initialValues: {
        text: "hi",
        checked: true,
        radio: "a",
        file: undefined,
        hidden: "secret",
        notes: "note",
        choice: "one",
        choices: ["one", "two"],
      },
    });
    expect(form.field("/text").getProps()).toMatchObject({
      name: "/text",
      value: "hi",
    });
    const textProps = form.field("/text").getProps("input:email");
    expect(textProps).toMatchObject({ name: "/text", type: "email", value: "hi" });
    textProps.onInput({
      currentTarget: { tagName: "INPUT", type: "email", value: "new" } as never,
    });
    expect(form.values()).toMatchObject({ text: "new" });

    const inputProps = form.field("/text").getProps("input");
    expect(inputProps).toMatchObject({ name: "/text", type: "text" });

    const checkbox = form.field("/checked").getProps("input:checkbox");
    expect(checkbox).toMatchObject({ name: "/checked", type: "checkbox", checked: true });
    checkbox.onChange({
      currentTarget: { tagName: "INPUT", type: "checkbox", checked: false } as never,
    });
    expect(form.values()).toMatchObject({ checked: false });

    const radio = form.field("/radio").getProps("input:radio", { value: "a" });
    expect(radio).toMatchObject({ name: "/radio", type: "radio", value: "a", checked: true });
    radio.onChange({
      currentTarget: { tagName: "INPUT", type: "radio", value: "b", checked: true } as never,
    });
    expect(form.values()).toMatchObject({ radio: "b" });
    radio.onChange({
      currentTarget: { tagName: "INPUT", type: "radio", value: "a", checked: false } as never,
    });
    expect(form.values()).toMatchObject({ radio: "b" });

    const file = form.field("/file").getProps("input:file", { multiple: true });
    expect(file).toMatchObject({ name: "/file", type: "file", multiple: true });
    expect("value" in file).toBe(false);
    const fileOne = {} as never;
    const fileTwo = {} as never;
    file.onChange({
      currentTarget: { tagName: "INPUT", type: "file", files: [fileOne, fileTwo] } as never,
    });
    expect(form.values()).toMatchObject({ file: [fileOne, fileTwo] });

    expect(form.field("/hidden").getProps("input:hidden")).toEqual({
      name: "/hidden",
      type: "hidden",
      value: "secret",
    });

    const textarea = form.field("/notes").getProps("textarea");
    expect(textarea).toMatchObject({ name: "/notes", value: "note" });
    textarea.onInput({ currentTarget: { tagName: "TEXTAREA", value: "changed" } as never });
    expect(form.values()).toMatchObject({ notes: "changed" });

    const select = form.field("/choice").getProps("select");
    expect(select).toMatchObject({ name: "/choice", value: "one" });
    select.onChange({ currentTarget: { tagName: "SELECT", value: "two" } as never });
    expect(form.values()).toMatchObject({ choice: "two" });

    const multiple = form.field("/choices").getProps("select:multiple");
    expect(multiple).toMatchObject({ name: "/choices", value: ["one", "two"], multiple: true });
    multiple.onChange({
      currentTarget: {
        tagName: "SELECT",
        selectedOptions: [{ value: "one" }, { value: "three" }],
      } as never,
    });
    expect(form.values()).toMatchObject({ choices: ["one", "three"] });
  });

  it("wires getProps onBlur to field validation", () => {
    const form = formOf();
    const props = form.field("/email").getProps("input:email");
    props.onBlur();
    expect(form.field("/email").errors()).toEqual(["Email is required"]);
    form.field("/email").setValue("ada@example.com");
    props.onBlur();
    expect(form.field("/email").errors()).toEqual([]);
  });

  it("supports arrays through field(): append, remove, restore, swap, patch and compacted parse", async () => {
    const AddressSchema = Schema.Struct({
      zip: Schema.NonEmptyString.pipe(Schema.annotateKey({ messageMissingKey: "Zip is required" })),
      street: Schema.String,
    });
    const schema = Schema.Struct({
      addresses: Schema.Array(AddressSchema),
    });
    const form = createForm(schema).create({
      initialValues: {
        addresses: [
          { zip: "10001", street: "One" },
          { zip: "10002", street: "Two" },
        ],
      },
    });
    const addresses = form.field("/addresses");
    expect(addresses).toBe(form.array("/addresses"));
    expect(addresses.path).toBe("/addresses");
    expect(addresses.value()).toEqual([
      { zip: "10001", street: "One" },
      { zip: "10002", street: "Two" },
    ]);
    expect(addresses.items().map((scope) => scope.index)).toEqual([0, 1]);
    expect(addresses.at(0).removed).toBe(false);
    expect(addresses.at(0).field("/addresses/0/zip").name).toBe("/addresses/0/zip");

    addresses.append({ zip: "", street: "Three" });
    expect(addresses.items().map((scope) => scope.index)).toEqual([0, 1, 2]);
    expect(form.values()).toMatchObject({
      addresses: [
        { zip: "10001", street: "One" },
        { zip: "10002", street: "Two" },
        { zip: "", street: "Three" },
      ],
    });

    addresses.remove(0);
    expect(addresses.items().map((scope) => scope.index)).toEqual([1, 2]);
    expect(addresses.items({ includeRemoved: true }).map((scope) => scope.index)).toEqual([
      0, 1, 2,
    ]);
    expect(addresses.at(0).removed).toBe(true);
    expect(addresses.removed()).toEqual([
      { path: "/addresses/0", value: { zip: "10001", street: "One" } },
    ]);
    expect(form.errors()).not.toContainEqual(expect.objectContaining({ path: "/addresses/0/zip" }));

    let failure = await invalidOf(form.parse());
    expect(failure.errors).toEqual([{ path: "/addresses/2/zip", errors: ["Zip is required"] }]);
    form.setValue("/addresses/2/zip", "10003");
    await expect(form.parse().promise()).resolves.toEqual({
      addresses: [
        { zip: "10002", street: "Two" },
        { zip: "10003", street: "Three" },
      ],
    });

    addresses.restore(0);
    expect(addresses.at(0).removed).toBe(false);
    expect(addresses.items().map((scope) => scope.index)).toEqual([0, 1, 2]);

    addresses.swap(0, 1);
    expect(addresses.value()).toEqual([
      { zip: "10002", street: "Two" },
      { zip: "10001", street: "One" },
      { zip: "10003", street: "Three" },
    ]);

    addresses.remove(1);
    const patch = form.patch();
    expect(patch.removed).toEqual([
      { path: "/addresses/1", value: { zip: "10001", street: "One" } },
    ]);
    expect(patch.appended).toEqual([
      { path: "/addresses/2", value: { zip: "10003", street: "Three" } },
    ]);

    addresses.setValue([]);
    expect(addresses.removed()).toEqual([]);
    expect(form.removed()).toEqual([]);
  });

  it("filters nested reject errors and clears them on changes", () => {
    const schema = Schema.Struct({
      email: Schema.String,
      profile: Schema.Struct({ city: Schema.String, zip: Schema.String }),
      addresses: Schema.Array(Schema.Struct({ zip: Schema.String })),
    });
    const form = createForm(schema).create({
      initialValues: {
        email: "a@example.com",
        profile: { city: "Paris", zip: "75001" },
        addresses: [{ zip: "1" }, { zip: "2" }],
      },
    });
    form.reject({
      email: "Email is already taken",
      profile: { city: ["City is required"] },
      addresses: [{ zip: "Zip is required" }, { zip: [] }],
    });
    expect(form.field("/email").errors()).toEqual(["Email is already taken"]);
    expect(form.field("/profile/city").errors()).toEqual(["City is required"]);
    expect(form.field("/addresses/0/zip").errors()).toEqual(["Zip is required"]);
    expect(form.field("/addresses/1/zip").errors()).toEqual([]);
    form.setValue("/profile/city", "Lyon");
    expect(form.field("/profile/city").errors()).toEqual([]);
    form.rejectField("/profile", "Whole profile");
    expect(form.errors()).toContainEqual({ path: "/profile", errors: ["Whole profile"] });
  });

  it("caches context views internally and filters values, metadata and validation", () => {
    const schema = Schema.Struct({
      email: Schema.NonEmptyString.pipe(
        Schema.annotateKey({ messageMissingKey: "Email is required" }),
      ),
      address: Schema.Struct({
        city: Schema.NonEmptyString.pipe(
          Schema.annotateKey({ messageMissingKey: "City is required" }),
        ),
        zip: Schema.String,
      }),
    });
    const form = createForm(schema).create({
      initialValues: { email: "", address: { city: "Paris", zip: "75001" } },
    });
    const scopeOf = (options?: { readonly fields?: readonly string[] }) =>
      (
        form as unknown as {
          scope(options?: {
            readonly fields?: readonly string[];
          }): import("../src/index.js").FormScope<typeof schema>;
        }
      ).scope(options);
    const address = scopeOf({ fields: ["/address"] });
    const same = scopeOf({ fields: ["/address", "/address/zip"] });
    expect(same).toBe(address);
    expect(address.values()).toEqual({ address: { city: "Paris", zip: "75001" } });
    expect(address.errors()).toEqual([]);

    form.setValue("/address/city", "");
    expect(address.validate()).toBe(false);
    expect(form.field("/address/city").errors()).toEqual(["City is required"]);
    expect(address.errors()).toEqual([{ path: "/address/city", errors: ["City is required"] }]);
    expect(address.edited()).toBe(true);
    expect(address.dirty()).toBe(true);
    expect(() => address.field("/email")).toThrow(/outside this form context/);
    expect(() => address.array("/email")).toThrow(/outside this form context/);

    address.reject({ address: { city: "Server says no" } } as never);
    expect(address.errors()).toEqual([{ path: "/address/city", errors: ["Server says no"] }]);
    expect(form.field("/email").errors()).toEqual([]);

    const empty = scopeOf({ fields: [] });
    expect(empty.values()).toEqual({});
    expect(empty.validate()).toBe(true);
  });

  it("runs async checks, normalizes non-Effect results, ignores stale results and awaits them at parse", async () => {
    let resolveFirst: (value: ReadonlyArray<string>) => void = () => {};
    let resolveSecond: (value: ReadonlyArray<string>) => void = () => {};
    const calls: string[] = [];
    const token = createForm(Schema.Struct({ email: Schema.NonEmptyString }));
    const form = token.create({
      initialValues: { email: "" },
      checks: {
        "/email": (value) => {
          calls.push(String(value));
          return Effect.callback<ReadonlyArray<string>>((resume) => {
            if (value === "taken@example.com") {
              resolveFirst = (errors) => resume(Effect.succeed(errors));
            } else {
              resolveSecond = (errors) => resume(Effect.succeed(errors));
            }
            return Effect.void;
          });
        },
      },
    });
    form.setValue("/email", "taken@example.com");
    expect(fieldState(form, "/email")._tag).toBe("Validating");
    form.setValue("/email", "free@example.com");
    resolveFirst(["Email is already taken"]);
    expect(fieldState(form, "/email")._tag).toBe("Validating");
    resolveSecond([]);
    expect(fieldState(form, "/email")._tag).toBe("Valid");

    const pending = token.create({
      initialValues: { email: "" },
      checks: {
        "/email": (value) =>
          Effect.callback<ReadonlyArray<string>>((resume) => {
            setTimeout(() => resume(Effect.succeed(value === "bad" ? ["Taken"] : [])), 10);
            return Effect.void;
          }),
      },
    });
    pending.setValue("/email", "bad");
    const failure = await invalidOf(pending.parse());
    expect(failure.errors).toEqual([{ path: "/email", errors: ["Taken"] }]);

    const normalized = token.create({
      initialValues: { email: "" },
      checks: {
        "/email": (value) => {
          if (value === "plain") {
            return ["Plain error"];
          }
          if (value === "async") {
            return Promise.resolve(["Async error"]);
          }
          return (function* () {
            yield Effect.succeed("gen");
            return value === "generator" ? ["Generator error"] : [];
          })();
        },
      },
    });
    normalized.setValue("/email", "plain");
    expect(normalized.field("/email").errors()).toEqual(["Plain error"]);
    normalized.setValue("/email", "async");
    await Promise.resolve();
    await Promise.resolve();
    expect(normalized.field("/email").errors()).toEqual(["Async error"]);
    normalized.setValue("/email", "generator");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(normalized.field("/email").errors()).toEqual(["Generator error"]);
    normalized.setValue("/email", "ok");
    expect(normalized.field("/email").errors()).toEqual([]);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("maps thrown and rejected checks to messages consistently", async () => {
    const schema = Schema.Struct({ name: Schema.NonEmptyString });
    const token = createForm(schema);
    const thrown = token.create({
      initialValues: { name: "" },
      checks: {
        "/name": () => {
          throw new Error("Sync boom");
        },
      },
    });
    thrown.setValue("/name", "Ada");
    expect(thrown.field("/name").errors()).toEqual(["Sync boom"]);
    const rejected = token.create({
      initialValues: { name: "" },
      checks: { "/name": () => Promise.reject(new Error("Async boom")) },
    });
    rejected.setValue("/name", "Ada");
    await Promise.resolve();
    await Promise.resolve();
    expect(rejected.field("/name").errors()).toEqual(["Async boom"]);
  });

  it("validates and maps Standard Schema issues and thrown validation", async () => {
    type StandardInput = { email: string; profile: { city: string } };
    type StandardOutput = { email: string; profile: { city: string }; parsed?: boolean };
    const standard = {
      "~standard": {
        version: 1,
        vendor: "test",
        types: {
          input: { email: "", profile: { city: "" } } as StandardInput,
          output: { email: "", profile: { city: "" } } as StandardOutput,
        },
        validate: (value: unknown) => {
          const input = value as { email?: string; profile?: { city?: string } };
          if (input.email === "throw") {
            throw new Error("Boom");
          }
          if (input.email === "bad") {
            return {
              issues: [
                { message: "Bad email", path: ["email"] },
                { message: "Bad city", path: [{ key: "profile" }, { key: "city" }] },
                { message: "Root issue" },
              ],
            };
          }
          return { value: { ...input, parsed: true } as StandardOutput };
        },
      },
    } satisfies StandardSchema.StandardSchemaV1<StandardInput, StandardOutput>;
    const form = createForm(standard).create({
      initialValues: { email: "ok", profile: { city: "Paris" } },
    });
    form.setValue("/email", "bad");
    const failure = await invalidOf(form.parse());
    expect(failure.errors).toEqual([
      { path: "/email", errors: ["Bad email"] },
      { path: "/profile/city", errors: ["Bad city"] },
      { path: "", errors: ["Root issue"] },
    ]);
    expect(form.field("/email").errors()).toEqual(["Bad email"]);
    expect(form.field("/profile/city").errors()).toEqual(["Bad city"]);

    form.rejectField("/profile/city", []);
    form.setValue("/email", "throw");
    const thrown = await invalidOf(form.parse());
    expect(thrown.errors).toEqual([{ path: "", errors: ["Boom"] }]);

    form.setValue("/email", "ok");
    await expect(form.parse().promise()).resolves.toMatchObject({ parsed: true });
  });

  it("closes the field store for a field when interrupted async checks are cancelled", async () => {
    const token = createForm(Schema.Struct({ name: Schema.NonEmptyString }));
    const form = token.create({
      initialValues: { name: "" },
      checks: {
        "/name": () => Effect.sleep("1 second").pipe(Effect.as(["Never"])),
      },
    });
    form.setValue("/name", "Ada");
    expect(fieldState(form, "/name")._tag).toBe("Validating");
    form.reset();
    expect(fieldState(form, "/name")._tag).toBe("NotValidated");
  });
  it("supports root and container rejected errors through rejectField", () => {
    const schema = Schema.Struct({
      email: Schema.String,
      profile: Schema.Struct({ city: Schema.String }),
    });
    const form = createForm(schema).create({
      initialValues: { email: "a@example.com", profile: { city: "Paris" } },
    });
    form.rejectField("/profile", ["Whole profile"]);
    expect(form.field("/profile").errors()).toEqual(["Whole profile"]);
    expect(form.errors()).toContainEqual({ path: "/profile", errors: ["Whole profile"] });
    form.rejectField("", "Root failure");
    expect(form.errors()).toContainEqual({ path: "", errors: ["Root failure"] });
    form.rejectField("", []);
    expect(form.errors()).not.toContainEqual({ path: "", errors: ["Root failure"] });
  });

  it("clears array marks and rejected errors on nested setValues and whole-array setValue", async () => {
    const schema = Schema.Struct({
      profile: Schema.Struct({ city: Schema.String }),
      addresses: Schema.Array(Schema.Struct({ zip: Schema.String })),
    });
    const form = createForm(schema).create({
      initialValues: {
        profile: { city: "Paris" },
        addresses: [{ zip: "1" }, { zip: "2" }],
      },
    });
    const addresses = form.field("/addresses");
    addresses.remove(0);
    form.rejectField("/profile/city", "Bad city");
    form.setValues({ profile: { city: "Lyon" }, addresses: [{ zip: "3" }] });
    expect(form.values().profile.city).toBe("Lyon");
    expect(form.values().addresses).toEqual([{ zip: "3" }]);
    expect(form.field("/profile/city").errors()).toEqual([]);
    expect(addresses.removed()).toEqual([]);

    addresses.remove(0);
    expect(addresses.removed()).toEqual([{ path: "/addresses/0", value: { zip: "3" } }]);
    addresses.setValue([{ zip: "4" }]);
    expect(addresses.removed()).toEqual([]);
    expect(form.removed()).toEqual([]);
  });

  it("resets to updated initial values and computes dirty per field and context", () => {
    const schema = Schema.Struct({
      email: Schema.String,
      profile: Schema.Struct({ city: Schema.String }),
    });
    const form = createForm(schema).create({
      initialValues: { email: "a@example.com", profile: { city: "Paris" } },
    });
    expect(form.dirty()).toBe(false);
    expect(form.field("/profile/city").dirty()).toBe(false);
    form.field("/profile/city").setValue("Lyon");
    expect(form.field("/profile/city").dirty()).toBe(true);
    expect(form.field("/profile").dirty()).toBe(true);
    expect(form.dirty()).toBe(true);
    form.reset({ email: "b@example.com", profile: { city: "Nice" } });
    expect(form.values()).toEqual({ email: "b@example.com", profile: { city: "Nice" } });
    expect(form.dirty()).toBe(false);
    form.setValue("/email", "c@example.com");
    form.reset();
    expect(form.values()).toEqual({ email: "b@example.com", profile: { city: "Nice" } });
    expect(form.dirty()).toBe(false);
  });

  it("detects arrays from the schema even when initially empty and exposes row views", () => {
    const schema = Schema.Struct({
      addresses: Schema.Array(Schema.Struct({ zip: Schema.String })),
    });
    const form = createForm(schema).create({ initialValues: { addresses: [] } });
    const addresses = form.field("/addresses");
    expect(addresses.items()).toEqual([]);
    addresses.append({ zip: "1" });
    expect(addresses.items().map((row) => row.index)).toEqual([0]);
    const row = addresses.at(0);
    expect(row.values()).toEqual({ zip: "1" });
    row.setValue("/addresses/0/zip", "2");
    expect(row.field("/addresses/0/zip").value()).toBe("2");
    expect(row.dirty()).toBe(true);
    row.reject({ addresses: { 0: { zip: "Bad" } } } as never);
    expect(row.errors()).toContainEqual({ path: "/addresses/0/zip", errors: ["Bad"] });
    expect(row.validate()).toBe(false);
  });

  it("runs checks started by setValues and awaits pending checks at parse", async () => {
    let resolveCheck: (errors: ReadonlyArray<string>) => void = () => {};
    const form = createForm(Schema.Struct({ email: Schema.String })).create({
      initialValues: { email: "" },
      checks: {
        "/email": () =>
          new Promise<ReadonlyArray<string>>((resolve) => {
            resolveCheck = resolve;
          }),
      },
    });
    form.setValues({ email: "ada@example.com" });
    expect(fieldState(form, "/email")._tag).toBe("Validating");
    const parsing = form.parse().promise();
    resolveCheck(["Taken"]);
    await expect(parsing).rejects.toMatchObject({
      _tag: "FormInvalid",
      errors: [{ path: "/email", errors: ["Taken"] }],
    });
  });

  it("maps check failures from Effect and Promise to messages", async () => {
    const schema = Schema.Struct({ name: Schema.NonEmptyString });
    const token = createForm(schema);
    const failedEffect = token.create({
      initialValues: { name: "" },
      checks: { "/name": () => Effect.fail("Effect boom") },
    });
    failedEffect.setValue("/name", "Ada");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(failedEffect.field("/name").errors()).toEqual(["Effect boom"]);
    const rejectedPromise = token.create({
      initialValues: { name: "" },
      checks: { "/name": () => Promise.reject(new Error("Promise boom")) },
    });
    rejectedPromise.setValue("/name", "Ada");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(rejectedPromise.field("/name").errors()).toEqual(["Promise boom"]);
  });

  it("handles rejected Standard Schema validation as a root FormInvalid error", async () => {
    const standard = {
      "~standard": {
        version: 1,
        vendor: "test",
        types: {
          input: { email: "" },
          output: { email: "" },
        },
        validate: () => Promise.reject(new Error("Validation boom")),
      },
    } satisfies StandardSchema.StandardSchemaV1<{ email: string }, { email: string }>;
    const form = createForm(standard).create({ initialValues: { email: "x" } });
    const failure = await invalidOf(form.parse());
    expect(failure.errors).toEqual([{ path: "", errors: ["Validation boom"] }]);
  });
});
