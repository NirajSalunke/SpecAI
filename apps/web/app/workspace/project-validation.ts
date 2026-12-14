export const projectDescriptionLimit = 280

function normalize(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/gu, " ") : ""
}

export function validateProject(rawName: unknown, rawDescription: unknown) {
  const name = normalize(rawName)
  const description = normalize(rawDescription)
  const descriptionLength = [...description].length
  return {
    name,
    description,
    descriptionLength,
    errors: {
      nameError: !name || [...name].length > 80 ? "Enter a project name of 1–80 characters." : undefined,
      descriptionError: descriptionLength > projectDescriptionLimit ? "Use no more than 280 characters." : undefined,
    },
  }
}
